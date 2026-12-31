import { attachmentResponseSchema } from '@shared/schemas/attachments';
import { changeListResponseSchema } from '@shared/schemas/audit';
import { monthScheduleResponseSchema, taskResponseSchema } from '@shared/schemas/tasks';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../app';
import { addAttachment } from '../../test/attachments';
import { historyLength, historyOf, withoutHistory } from '../../test/audit';
import { APP_ORIGIN, errorCodeOf, get, sendJson, signInAs } from '../../test/client';
import { fakeGoogle, type FakeGoogle } from '../../test/google-drive';
import { envWithOverlap } from '../../test/overlap';
import { addStaff } from '../../test/staff';
import { addTask } from '../../test/tasks';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const bytes = (...values: (number | string)[]) =>
  new Uint8Array(
    values.flatMap((value) =>
      typeof value === 'number' ? [value] : [...new TextEncoder().encode(value)],
    ),
  );
const PDF = bytes('%PDF-1.7 a document that no one wrote');

interface Sent {
  fileName?: string;
  content?: BodyInit;
  headers?: Record<string, string>;
  bindings?: Cloudflare.Env;
}

/** Sends a file as the page of the task does. */
async function attach(staffId: number, taskId: number, sent: Sent = {}) {
  const { fileName = 'แผนงาน.pdf', content = PDF, headers, bindings = env } = sent;
  const size = content instanceof Uint8Array ? String(content.length) : '';
  return app.request(
    `/api/tasks/${taskId}/attachments?${new URLSearchParams({ fileName })}`,
    {
      method: 'POST',
      headers: {
        origin: APP_ORIGIN,
        cookie: await signInAs(staffId),
        'content-length': size,
        ...headers,
      },
      body: content,
    },
    bindings,
  );
}

async function attached(response: Response) {
  expect(response.status).toBe(201);
  const body: unknown = await response.json();
  const parsed = attachmentResponseSchema.parse(body);
  expect(body).toEqual(parsed);
  return parsed.attachment;
}

/** The files of a task, as its page shows them. */
async function filesOf(staffId: number, taskId: number) {
  const response = await get(`/api/tasks/${taskId}`, await signInAs(staffId));
  return taskResponseSchema.parse(await response.json()).task.attachments;
}

const open = async (staffId: number, taskId: number, id: number, bindings = env) =>
  get(`/api/tasks/${taskId}/attachments/${id}`, await signInAs(staffId), bindings);

const takeOut = async (staffId: number, taskId: number, id: number, bindings = env) =>
  sendJson('DELETE', `/api/tasks/${taskId}/attachments/${id}`, undefined, {
    cookie: await signInAs(staffId),
    bindings,
  });

async function expectTakenOut(response: Response) {
  expect(response.status).toBe(204);
  expect(await response.text()).toBe('');
}

/** Whether the database still knows of a file, shown or not. */
const isRemembered = async (id: number) =>
  (await env.DB.prepare('SELECT id FROM task_attachments WHERE id = ?1').bind(id).first()) !== null;

/** Drive hears of it after the answer. */
const untilForgotten = (...ids: number[]) =>
  vi.waitFor(async () => {
    for (const id of ids) {
      expect(await isRemembered(id)).toBe(false);
    }
  });

/** Drive has the file in its trash, and it can still come back. */
const untilTrashed = (id: number) =>
  vi.waitFor(async () => {
    const row = await env.DB.prepare(
      'SELECT removed_at, trashed_at FROM task_attachments WHERE id = ?1',
    )
      .bind(id)
      .first();
    const moment = expect.any(String) as string;
    expect(row).toEqual({ removed_at: moment, trashed_at: moment });
  });

/** Every request to move a file to the trash, or to delete one for good. */
const trashingsOf = ({ requests }: FakeGoogle) =>
  requests.filter((request) => /^(PATCH|DELETE) /.test(request)).map((r) => r.split(' ')[0]);

async function expectRefusal(response: Response, status: number, code: string) {
  expect({ status: response.status, code: await errorCodeOf(response) }).toEqual({ status, code });
}

/** Deletes a task as it is now. */
async function deleteTask(staffId: number, taskId: number, bindings = env) {
  const cookie = await signInAs(staffId);
  const seen = await get(`/api/tasks/${taskId}`, cookie);
  const { updatedAt, attachments } = taskResponseSchema.parse(await seen.json()).task;
  const version = new URLSearchParams({ updatedAt, fileCount: String(attachments.length) });
  return sendJson('DELETE', `/api/tasks/${taskId}?${version}`, undefined, { cookie, bindings });
}

const silenceErrors = () => vi.spyOn(console, 'error').mockImplementation(() => undefined);

/** Runs `attempt` with every time limit at its end from the start. */
async function inNoTime<Result>(attempt: () => Promise<Result>) {
  const { setTimeout } = globalThis;
  const hurry = vi
    .spyOn(globalThis, 'setTimeout')
    .mockImplementation(((run: () => void) => setTimeout(run, 20)) as typeof setTimeout);
  try {
    return await attempt();
  } finally {
    hurry.mockRestore();
  }
}

describe('attaching a file', () => {
  it('keeps it in Drive by year under the number of the task, and records it once', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-31T18:00:00Z'), toFake: ['Date'] });
    const google = fakeGoogle();
    const creator = await addStaff();
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });

    const file = await attached(await attach(creator, taskId, { bindings: google.bindings }));

    const values = { fileName: 'แผนงาน.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length };
    expect(file).toEqual({ id: expect.any(Number) as number, ...values, isRemovable: true });
    expect(await filesOf(creator, taskId)).toEqual([file]);
    // It is 2027 in Thailand by then.
    expect(google.paths()).toEqual([`ไฟล์แนบงาน/2570/${taskId} แผนงาน.pdf`]);
    expect([...google.files.values()].at(-1)).toMatchObject({
      mimeType: 'application/pdf',
      content: PDF,
    });
    expect(await historyOf('task', taskId)).toEqual([
      { actor: creator, action: 'attachment.create', before: null, after: values },
    ]);
  });

  it('answers with nothing of Google, and lets nobody read it from the task either', async () => {
    const google = fakeGoogle();
    const creator = await addStaff();
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    const uploaded = await attach(creator, taskId, { bindings: google.bindings });
    const { id } = await attached(uploaded.clone());
    const cookie = await signInAs(creator);
    const opened = await open(creator, taskId, id, google.bindings);

    const answers = [uploaded, await get(`/api/tasks/${taskId}`, cookie), opened];
    google.trouble = 'refusesToken';
    answers.push(await attach(creator, taskId, { bindings: google.bindings }));
    for (const answer of answers) {
      const text = JSON.stringify([...answer.headers]) + (await answer.text());
      for (const secret of google.secrets()) {
        expect(text).not.toContain(secret);
      }
    }
  });

  it('keeps the version of the task, so a form that is open can still be saved', async () => {
    const creator = await addStaff();
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    const cookie = await signInAs(creator);
    const versionNow = async () =>
      taskResponseSchema.parse(await (await get(`/api/tasks/${taskId}`, cookie)).json()).task
        .updatedAt;
    const before = await versionNow();
    await attached(await attach(creator, taskId));
    expect(await versionNow()).toBe(before);
  });

  it('is for the creator and a schedule manager, and tells them so', async () => {
    const [creator, assignee, manager] = [
      await addStaff(),
      await addStaff(),
      await addStaff({ roles: ['schedule_manager'] }),
    ];
    const others = [assignee, await addStaff(), await addStaff({ roles: ['admin'] })];
    const taskId = await addTask({
      startDate: '2027-01-05',
      createdBy: creator,
      assignees: [assignee],
    });
    const actionsOf = async (staffId: number) => {
      const response = await get(`/api/tasks/${taskId}`, await signInAs(staffId));
      return taskResponseSchema.parse(await response.json()).task.actions;
    };

    for (const staffId of [creator, manager]) {
      expect(await actionsOf(staffId)).toContain('attach');
      await attached(await attach(staffId, taskId));
    }
    for (const staffId of others) {
      expect(await actionsOf(staffId)).not.toContain('attach');
      await expectRefusal(await attach(staffId, taskId), 403, 'FORBIDDEN');
    }
    expect(await filesOf(creator, taskId)).toHaveLength(2);
  });

  it('finds no draft of someone else, and no task that does not exist', async () => {
    const [creator, other] = [await addStaff(), await addStaff()];
    const draft = await addTask({
      startDate: '2027-01-05',
      status: 'draft',
      createdBy: creator,
    });
    await attached(await attach(creator, draft));
    await expectRefusal(await attach(other, draft), 404, 'TASK_NOT_FOUND');
    await expectRefusal(await attach(creator, 999_999), 404, 'TASK_NOT_FOUND');
  });

  it('is refused for a cancelled task until it is restored', async () => {
    const creator = await addStaff();
    const taskId = await addTask({
      startDate: '2027-01-05',
      status: 'cancelled',
      createdBy: creator,
    });
    const response = await get(`/api/tasks/${taskId}`, await signInAs(creator));
    const { task } = taskResponseSchema.parse(await response.json());
    expect(task.actions).not.toContain('attach');
    await expectRefusal(await attach(creator, taskId), 409, 'TASK_CANCELLED');
  });

  describe('looks at the content together with the name', () => {
    const png = bytes(0x89, 'PNG\r\n', 0x1a, '\n', 'rest');
    const jpeg = bytes(0xff, 0xd8, 0xff, 0xe0, 'rest');
    const zip = bytes('PK', 3, 4, 'rest');
    const oldOffice = bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 'rest');
    const office = 'application/vnd.openxmlformats-officedocument';

    it.each([
      ['a.jpg', jpeg, 'image/jpeg'],
      ['a.JPEG', jpeg, 'image/jpeg'],
      ['a.png', png, 'image/png'],
      ['a.webp', bytes('RIFF', 1, 2, 3, 4, 'WEBPVP8 '), 'image/webp'],
      ['a.b.pdf', PDF, 'application/pdf'],
      ['a.doc', oldOffice, 'application/msword'],
      ['a.xls', oldOffice, 'application/vnd.ms-excel'],
      ['a.ppt', oldOffice, 'application/vnd.ms-powerpoint'],
      ['a.docx', zip, `${office}.wordprocessingml.document`],
      ['a.xlsx', zip, `${office}.spreadsheetml.sheet`],
      ['a.pptx', zip, `${office}.presentationml.presentation`],
    ])('takes %s, whatever type the browser says it is', async (fileName, content, mimeType) => {
      const creator = await addStaff();
      const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
      const headers = { 'content-type': 'text/html' };
      const file = await attached(await attach(creator, taskId, { fileName, content, headers }));
      expect(file).toMatchObject({ fileName, mimeType });
    });

    it.each([
      ['a type that no task takes', 'a.gif', bytes('GIF89a')],
      ['a picture that the browser has not converted', 'a.heic', bytes(0, 0, 0, 24, 'ftypheic')],
      ['a page', 'a.html', bytes('<!doctype html>')],
      ['a page with the name of a picture', 'a.png', bytes('<!doctype html>')],
      ['one type with the name of another', 'a.jpg', png],
      ['a file that ends before its signature does', 'a.png', png.slice(0, 7)],
      ['a sound with the start of a WebP', 'a.webp', bytes('RIFF', 1, 2, 3, 4, 'WAVEfmt ')],
      ['a name without an ending', 'pdf-', PDF],
      ['an empty file', 'a.pdf', bytes()],
    ])('refuses %s', async (_name, fileName, content) => {
      const google = fakeGoogle();
      const creator = await addStaff();
      const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
      const response = await attach(creator, taskId, {
        fileName,
        content,
        bindings: google.bindings,
      });
      await expectRefusal(response, 415, 'FILE_TYPE_NOT_ACCEPTED');
      expect(google.requests).toEqual([]);
    });
  });

  it.each(['', '   ', 'ก'.repeat(252) + '.pdf', 'a\r\nb.pdf'])(
    'refuses a name that no file should have: %j',
    async (fileName) => {
      const creator = await addStaff();
      const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
      await expectRefusal(await attach(creator, taskId, { fileName }), 400, 'VALIDATION_ERROR');
    },
  );

  describe('of a size', () => {
    const MOST_BYTES = 10 * 1024 * 1024;
    /** A body that notices when any of it is read. */
    const untouched = () => {
      const pull = vi.fn();
      return { pull, content: new ReadableStream({ pull }, { highWaterMark: 0 }) };
    };

    it('of 10 MB is taken whole', async () => {
      const google = fakeGoogle();
      const creator = await addStaff();
      const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
      const content = new Uint8Array(MOST_BYTES);
      content.set(PDF);
      const response = await attach(creator, taskId, { content, bindings: google.bindings });
      expect(await attached(response)).toMatchObject({ sizeBytes: MOST_BYTES });
      expect([...google.files.values()].at(-1)?.content?.length).toBe(MOST_BYTES);
    });

    it.each([
      ['over 10 MB', { 'content-length': String(MOST_BYTES + 1) }, 413, 'PAYLOAD_TOO_LARGE'],
      ['that is not declared', { 'content-length': '' }, 411, 'LENGTH_REQUIRED'],
      [
        'that may not be the real one',
        { 'content-length': '10', 'transfer-encoding': 'chunked' },
        411,
        'LENGTH_REQUIRED',
      ],
    ])('%s is refused before any of it is read', async (_name, headers, status, code) => {
      const creator = await addStaff();
      const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
      const { pull, content } = untouched();
      await expectRefusal(await attach(creator, taskId, { content, headers }), status, code);
      expect(pull).not.toHaveBeenCalled();
    });

    it.each([
      ['fewer', PDF.length + 1],
      ['more', PDF.length - 1],
    ])('is not kept when %s bytes come than were declared', async (_name, declared) => {
      silenceErrors();
      const google = fakeGoogle();
      const creator = await addStaff();
      const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
      const response = await attach(creator, taskId, {
        headers: { 'content-length': String(declared) },
        bindings: google.bindings,
      });
      await expectRefusal(response, 503, 'DRIVE_UNAVAILABLE');
      expect(await filesOf(creator, taskId)).toEqual([]);
      expect(google.paths()).toEqual([]);
    });
  });

  describe('up to 10 for each task', () => {
    const fill = async (creator: number, taskId: number, count: number, values = {}) => {
      for (let index = 0; index < count; index += 1) {
        await addAttachment({ taskId, uploadedBy: creator, ...values });
      }
    };

    it('takes the 10th and refuses the 11th before Google hears of it', async () => {
      const google = fakeGoogle();
      const creator = await addStaff();
      const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
      await fill(creator, taskId, 8);
      await fill(creator, taskId, 1, { status: 'uploading' });
      await attached(await attach(creator, taskId, { bindings: google.bindings }));
      google.requests.length = 0;

      const refused = await attach(creator, taskId, { bindings: google.bindings });
      await expectRefusal(refused, 409, 'TOO_MANY_ATTACHMENTS');
      expect(google.requests).toEqual([]);
    });

    it('does not count what was taken out, or has been on its way for over an hour', async () => {
      const creator = await addStaff();
      const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
      await fill(creator, taskId, 9);
      await fill(creator, taskId, 5, { removedAt: '2027-01-01T00:00:00.000Z' });
      const createdAt = new Date(Date.now() - 61 * 60 * 1000).toISOString();
      await fill(creator, taskId, 5, { status: 'uploading', createdAt });
      expect(await filesOf(creator, taskId)).toHaveLength(9);
      await attached(await attach(creator, taskId));
    });

    it('holds for two files sent at once', async () => {
      const google = fakeGoogle();
      const creator = await addStaff();
      const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
      await fill(creator, taskId, 9);
      const answers = await Promise.all(
        [1, 2].map(() => attach(creator, taskId, { bindings: google.bindings })),
      );
      expect(answers.map(({ status }) => status).toSorted()).toEqual([201, 409]);
      expect(await filesOf(creator, taskId)).toHaveLength(10);
    });
  });

  it('is not kept when the task is deleted while the file is on its way', async () => {
    const google = fakeGoogle();
    const creator = await addStaff();
    const manager = await addStaff({ roles: ['schedule_manager'] });
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    google.onUpload = async () => {
      expect((await deleteTask(manager, taskId, google.bindings)).status).toBe(204);
    };

    const response = await attach(creator, taskId, { bindings: google.bindings });
    await expectRefusal(response, 404, 'TASK_NOT_FOUND');
    expect(google.paths()).toEqual([]);
    expect((await historyOf('task', taskId)).map(({ action }) => action)).toEqual(['task.delete']);
  });

  it('is not kept when the task is cancelled while the file is on its way', async () => {
    const google = fakeGoogle();
    const creator = await addStaff();
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    google.onUpload = async () => {
      await env.DB.prepare("UPDATE tasks SET status = 'cancelled' WHERE id = ?1")
        .bind(taskId)
        .run();
    };

    const response = await attach(creator, taskId, { bindings: google.bindings });
    await expectRefusal(response, 409, 'TASK_CANCELLED');
    expect(await filesOf(creator, taskId)).toEqual([]);
    expect(google.paths()).toEqual([]);
    expect(await historyOf('task', taskId)).toEqual([]);
  });

  it('is not kept when it took over an hour, because others may have its place by then', async () => {
    const google = fakeGoogle();
    const creator = await addStaff();
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    google.onUpload = async () => {
      await env.DB.prepare('UPDATE task_attachments SET created_at = ?1 WHERE task_id = ?2')
        .bind(new Date(Date.now() - 61 * 60 * 1000).toISOString(), taskId)
        .run();
    };

    const response = await attach(creator, taskId, { bindings: google.bindings });
    await expectRefusal(response, 503, 'DRIVE_UNAVAILABLE');
    expect(await filesOf(creator, taskId)).toEqual([]);
    expect(google.paths()).toEqual([]);
  });

  it('leaves nothing behind when the person’s own connection is lost halfway', async () => {
    silenceErrors();
    const google = fakeGoogle();
    const creator = await addStaff();
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    let isStarted = false;
    const content = new ReadableStream({
      pull(controller) {
        if (isStarted) {
          controller.error(new TypeError('Network connection lost.'));
        } else {
          isStarted = true;
          controller.enqueue(PDF);
        }
      },
    });
    await attach(creator, taskId, {
      content,
      headers: { 'content-length': '5000' },
      bindings: google.bindings,
    });
    const left = await env.DB.prepare(
      'SELECT count(*) AS total FROM task_attachments WHERE task_id = ?1 AND removed_at IS NULL',
    )
      .bind(taskId)
      .first<number>('total');
    expect(left).toBe(0);
    expect(google.paths()).toEqual([]);
  });

  it('is not kept when its history cannot be written', async () => {
    const google = fakeGoogle();
    const creator = await addStaff();
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    // `withoutHistory` puts the real `fetch` back once this is done.
    const response = await withoutHistory(() =>
      attach(creator, taskId, { bindings: google.bindings }),
    );
    expect(response.status).toBe(500);
    expect(await filesOf(creator, taskId)).toEqual([]);
    expect(google.paths()).toEqual([]);
  });
});

describe('when Google Drive cannot be used', () => {
  const TROUBLES = ['refusesToken', 'refusesAccess', 'isSilent', 'stallsAnswer'] as const;

  it.each([...TROUBLES, 'cutsUpload', 'stallsUpload', 'keepsQuietAfterUpload'] as const)(
    'attaching is refused for now and leaves nothing behind: %s',
    async (trouble) => {
      silenceErrors();
      const google = fakeGoogle();
      const creator = await addStaff();
      const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
      const past = await historyLength();
      google.trouble = trouble;

      const response = await inNoTime(() => attach(creator, taskId, { bindings: google.bindings }));
      await expectRefusal(response, 503, 'DRIVE_UNAVAILABLE');
      expect(await filesOf(creator, taskId)).toEqual([]);
      expect(google.paths()).toEqual([]);
      expect(await historyLength()).toBe(past);

      // It works again as soon as Google does.
      google.trouble = undefined;
      await attached(await attach(creator, taskId, { bindings: google.bindings }));
    },
  );

  it.each(TROUBLES)(
    'opening is refused for now, and the task is as usable as ever: %s',
    async (trouble) => {
      silenceErrors();
      const google = fakeGoogle();
      const creator = await addStaff();
      const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
      const { id } = await attached(await attach(creator, taskId, { bindings: google.bindings }));
      // Another refresh token, so that no access token is left over.
      const bindings = { ...google.bindings, GOOGLE_REFRESH_TOKEN: 'one-that-ended' };
      google.trouble = trouble;

      await expectRefusal(
        await inNoTime(() => open(creator, taskId, id, bindings)),
        503,
        'DRIVE_UNAVAILABLE',
      );
      const cookie = await signInAs(creator);
      const seen = await get(`/api/tasks/${taskId}`, cookie, bindings);
      const { updatedAt } = taskResponseSchema.parse(await seen.json()).task;
      const cancel = { status: 'cancelled', updatedAt };
      const path = `/api/tasks/${taskId}/status`;
      expect((await sendJson('PUT', path, cancel, { cookie, bindings })).status).toBe(200);
    },
  );
});

describe('the access to Google', () => {
  const tokensAskedOf = ({ requests }: FakeGoogle) =>
    requests.filter((request) => request === 'POST /token').length;

  it('is asked for once, and again when it is about to end', async () => {
    const google = fakeGoogle();
    const creator = await addStaff();
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    const send = async () => attached(await attach(creator, taskId, { bindings: google.bindings }));
    await send();
    await send();
    expect(tokensAskedOf(google)).toBe(1);

    vi.useFakeTimers({ now: Date.now() + 59 * 60 * 1000, toFake: ['Date'] });
    await send();
    expect(tokensAskedOf(google)).toBe(2);
  });

  it('uses the folders that are there already', async () => {
    const google = fakeGoogle();
    const creator = await addStaff();
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    for (const fileName of ['หนึ่ง.pdf', 'สอง.pdf']) {
      await attached(await attach(creator, taskId, { fileName, bindings: google.bindings }));
    }
    const folders = [...google.files.values()].filter(({ content }) => !content);
    expect(folders).toHaveLength(2);
  });
});

describe('a developer’s machine', () => {
  it('keeps files in memory and never calls Google', async () => {
    const google = fakeGoogle({ appEnv: 'local' });
    const creator = await addStaff();
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    const { id } = await attached(await attach(creator, taskId, { bindings: google.bindings }));
    const file = await open(creator, taskId, id, google.bindings);
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(PDF);
    expect(google.requests).toEqual([]);
  });

  it.each(['staging', 'production', 'Local', ''])(
    'is the only place that does: "%s" uses Google',
    async (appEnv) => {
      const google = fakeGoogle({ appEnv });
      const creator = await addStaff();
      const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
      await attached(await attach(creator, taskId, { bindings: google.bindings }));
      expect(google.paths()).toHaveLength(1);
      // The sample files of a developer's machine are not there either.
      const sample = await addAttachment({
        taskId,
        uploadedBy: creator,
        driveFileId: `sample-document`,
      });
      expect((await open(creator, taskId, sample, google.bindings)).status).toBe(404);
      await env.DB.prepare('DELETE FROM task_attachments WHERE id = ?1').bind(sample).run();
    },
  );
});

describe('opening a file', () => {
  it('shows a picture in the page and downloads anything else, by its own name', async () => {
    const google = fakeGoogle();
    const creator = await addStaff();
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    const png = bytes(0x89, 'PNG\r\n', 0x1a, '\n', 'rest');
    const { bindings } = google;
    const picture = await attached(
      await attach(creator, taskId, { fileName: 'a.png', content: png, bindings }),
    );
    const document = await attached(
      await attach(creator, taskId, { fileName: "แผน 'ก' (1).pdf", bindings }),
    );

    const shown = await open(creator, taskId, picture.id, bindings);
    expect(shown.status).toBe(200);
    expect(shown.headers.get('content-type')).toBe('image/png');
    expect(shown.headers.get('content-disposition')).toBe("inline; filename*=UTF-8''a.png");
    expect(new Uint8Array(await shown.arrayBuffer())).toEqual(png);

    const downloaded = await open(creator, taskId, document.id, bindings);
    expect(downloaded.headers.get('content-type')).toBe('application/pdf');
    expect(downloaded.headers.get('content-disposition')).toBe(
      "attachment; filename*=UTF-8''%E0%B9%81%E0%B8%9C%E0%B8%99%20%27%E0%B8%81%27%20%281%29.pdf",
    );
    expect(new Uint8Array(await downloaded.arrayBuffer())).toEqual(PDF);

    for (const { headers } of [shown, downloaded]) {
      expect(headers.get('x-content-type-options')).toBe('nosniff');
      expect(headers.get('cache-control')).toBe('private, no-store');
      expect(headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
    }
  });

  it('is for everyone who sees the task, a cancelled one too, and nobody without a session', async () => {
    const creator = await addStaff();
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    const { id } = await attached(await attach(creator, taskId));
    await env.DB.prepare("UPDATE tasks SET status = 'cancelled' WHERE id = ?1").bind(taskId).run();

    expect((await open(await addStaff(), taskId, id)).status).toBe(200);
    const anonymous = await get(`/api/tasks/${taskId}/attachments/${id}`);
    await expectRefusal(anonymous, 401, 'UNAUTHENTICATED');
  });

  it('of a draft is only for those who see the draft', async () => {
    const [creator, other] = [await addStaff(), await addStaff({ roles: ['admin'] })];
    const manager = await addStaff({ roles: ['schedule_manager'] });
    const taskId = await addTask({
      startDate: '2027-01-05',
      status: 'draft',
      createdBy: creator,
    });
    const { id } = await attached(await attach(creator, taskId));
    for (const staffId of [creator, manager]) {
      expect((await open(staffId, taskId, id)).status).toBe(200);
    }
    await expectRefusal(await open(other, taskId, id), 404, 'TASK_NOT_FOUND');
  });

  it('finds no file through another task, and none that is not there yet or any more', async () => {
    const [creator, other] = [await addStaff(), await addStaff()];
    const draft = await addTask({ startDate: '2027-01-05', status: 'draft', createdBy: creator });
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: other });
    const { id: hidden } = await attached(await attach(creator, draft));
    const uploading = await addAttachment({ taskId, uploadedBy: other, status: 'uploading' });
    const removed = await addAttachment({ taskId, uploadedBy: other, removedAt: '2027-01-01' });
    for (const id of [hidden, uploading, removed, 999_999]) {
      await expectRefusal(await open(other, taskId, id), 404, 'ATTACHMENT_NOT_FOUND');
    }
  });
});

describe('a file that someone took out of Drive by hand', () => {
  it.each([
    [
      'is in its trash',
      (google: FakeGoogle, id: string) => (google.files.get(id)!.trashed = true),
      untilTrashed,
    ],
    // It cannot come back.
    ['is gone', (google: FakeGoogle, id: string) => google.files.delete(id), untilForgotten],
  ])('says so when it %s, and can be taken out of the task', async (_where, take, untilDone) => {
    const google = fakeGoogle();
    const { bindings } = google;
    const creator = await addStaff();
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    const file = await attached(await attach(creator, taskId, { bindings }));
    take(google, [...google.files.keys()].at(-1)!);

    const opened = await open(creator, taskId, file.id, bindings);
    await expectRefusal(opened, 404, 'ATTACHMENT_NOT_IN_DRIVE');
    // The task does not look for it by itself.
    expect(await filesOf(creator, taskId)).toEqual([file]);
    await expectRefusal(
      await takeOut(await addStaff(), taskId, file.id, bindings),
      403,
      'FORBIDDEN',
    );

    await expectTakenOut(await takeOut(creator, taskId, file.id, bindings));
    expect(await filesOf(creator, taskId)).toEqual([]);
    await untilDone(file.id);
  });
});

describe('taking a file out', () => {
  const VALUES = { fileName: 'แผนงาน.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length };

  it('hides it, records it once, and moves it to the trash of Drive', async () => {
    const google = fakeGoogle();
    const { bindings } = google;
    const creator = await addStaff();
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    const kept = await attached(await attach(creator, taskId, { fileName: 'อยู่ต่อ.pdf', bindings }));
    const { id } = await attached(await attach(creator, taskId, { bindings }));

    await expectTakenOut(await takeOut(creator, taskId, id, bindings));

    expect(await filesOf(creator, taskId)).toEqual([kept]);
    await expectRefusal(await open(creator, taskId, id, bindings), 404, 'ATTACHMENT_NOT_FOUND');
    expect((await historyOf('task', taskId)).at(-1)).toEqual({
      actor: creator,
      action: 'attachment.delete',
      before: VALUES,
      after: null,
    });
    await untilTrashed(id);
    expect(google.paths()).toEqual([expect.stringMatching(/ อยู่ต่อ\.pdf$/)]);
    // It is in the trash and not gone, and Google was asked once.
    expect([...google.files.values()].filter(({ trashed }) => trashed)).toHaveLength(1);
    expect(trashingsOf(google)).toEqual(['PATCH']);
    await expectRefusal(await takeOut(creator, taskId, id, bindings), 404, 'ATTACHMENT_NOT_FOUND');
  });

  it('is for whoever attached it to their own task and a schedule manager, and tells them so', async () => {
    const [creator, manager] = [await addStaff(), await addStaff({ roles: ['schedule_manager'] })];
    const others = [await addStaff(), await addStaff({ roles: ['admin'] })];
    const taskId = await addTask({
      startDate: '2027-01-05',
      createdBy: creator,
      assignees: others,
    });
    const own = await attached(await attach(creator, taskId));
    const ofManager = await attached(await attach(manager, taskId));
    // Left from a time when they managed the schedule.
    const ofOther = await addAttachment({ taskId, uploadedBy: others[0]! });
    const ids = [own.id, ofManager.id, ofOther];
    const offeredTo = async (staffId: number) =>
      (await filesOf(staffId, taskId)).filter((file) => file.isRemovable).map(({ id }) => id);

    for (const staffId of others) {
      expect(await offeredTo(staffId)).toEqual([]);
      for (const id of ids) {
        await expectRefusal(await takeOut(staffId, taskId, id), 403, 'FORBIDDEN');
      }
    }
    expect(await offeredTo(creator)).toEqual([own.id]);
    for (const id of [ofManager.id, ofOther]) {
      await expectRefusal(await takeOut(creator, taskId, id), 403, 'FORBIDDEN');
    }
    expect(await offeredTo(manager)).toEqual(ids);

    await expectTakenOut(await takeOut(creator, taskId, own.id));
    await expectTakenOut(await takeOut(manager, taskId, ofManager.id));
    await expectTakenOut(await takeOut(manager, taskId, ofOther));
    expect(await filesOf(creator, taskId)).toEqual([]);
  });

  it('is refused for a cancelled task until it is restored', async () => {
    const creator = await addStaff();
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    const { id } = await attached(await attach(creator, taskId));
    const setStatus = (status: string) =>
      env.DB.prepare('UPDATE tasks SET status = ?1 WHERE id = ?2').bind(status, taskId).run();

    // Between what the request reads and what it writes, and then before it.
    const overlapping = envWithOverlap(async () => void (await setStatus('cancelled')));
    for (const bindings of [overlapping, env]) {
      await expectRefusal(await takeOut(creator, taskId, id, bindings), 409, 'TASK_CANCELLED');
    }
    expect(await filesOf(creator, taskId)).toMatchObject([{ id, isRemovable: false }]);

    await setStatus('confirmed');
    expect(await filesOf(creator, taskId)).toMatchObject([{ id, isRemovable: true }]);
    await expectTakenOut(await takeOut(creator, taskId, id));
  });

  it('finds no file of a hidden draft, of another task, or that is not there yet', async () => {
    const [creator, other] = [await addStaff(), await addStaff()];
    const draft = await addTask({ startDate: '2027-01-05', status: 'draft', createdBy: creator });
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: other });
    const { id } = await attached(await attach(creator, draft));
    const uploading = await addAttachment({ taskId, uploadedBy: other, status: 'uploading' });
    await expectRefusal(await takeOut(other, draft, id), 404, 'TASK_NOT_FOUND');
    for (const hidden of [id, uploading, 999_999]) {
      await expectRefusal(await takeOut(other, taskId, hidden), 404, 'ATTACHMENT_NOT_FOUND');
    }
    expect(await filesOf(creator, draft)).toHaveLength(1);
  });

  it('happens once when two people do it at once', async () => {
    const creator = await addStaff();
    const manager = await addStaff({ roles: ['schedule_manager'] });
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    const { id } = await attached(await attach(creator, taskId));
    const bindings = envWithOverlap(async () => {
      await expectTakenOut(await takeOut(manager, taskId, id));
    });
    await expectRefusal(await takeOut(creator, taskId, id, bindings), 404, 'ATTACHMENT_NOT_FOUND');
    expect((await historyOf('task', taskId)).map(({ actor, action }) => [actor, action])).toEqual([
      [creator, 'attachment.create'],
      [manager, 'attachment.delete'],
    ]);
  });

  it('keeps the version of the task, so a form that is open can still be saved', async () => {
    const creator = await addStaff();
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    const cookie = await signInAs(creator);
    const versionNow = async () =>
      taskResponseSchema.parse(await (await get(`/api/tasks/${taskId}`, cookie)).json()).task
        .updatedAt;
    const before = await versionNow();
    const { id } = await attached(await attach(creator, taskId));
    await expectTakenOut(await takeOut(creator, taskId, id));
    expect(await versionNow()).toBe(before);
  });

  it('does not happen when its history cannot be written', async () => {
    const creator = await addStaff();
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    const file = await attached(await attach(creator, taskId));
    const response = await withoutHistory(() => takeOut(creator, taskId, file.id));
    expect(response.status).toBe(500);
    expect(await filesOf(creator, taskId)).toEqual([file]);
    expect((await open(creator, taskId, file.id)).status).toBe(200);
  });

  it.each(['refusesToken', 'refusesTrash', 'isSilent'] as const)(
    'works while Google Drive does not, and leaves the file for a later clean-up: %s',
    async (trouble) => {
      const logged = silenceErrors();
      const google = fakeGoogle();
      const creator = await addStaff();
      const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
      const { id } = await attached(await attach(creator, taskId, { bindings: google.bindings }));
      const bindings = { ...google.bindings, GOOGLE_REFRESH_TOKEN: `${trouble}-token` };
      google.bindings.GOOGLE_REFRESH_TOKEN = bindings.GOOGLE_REFRESH_TOKEN;
      google.trouble = trouble;

      await inNoTime(async () => {
        await expectTakenOut(await takeOut(creator, taskId, id, bindings));
        await vi.waitFor(() =>
          expect(logged).toHaveBeenCalledWith(
            `Attachment ${id} is left for a later clean-up`,
            expect.any(Error),
          ),
        );
      });

      google.trouble = undefined;
      expect(await filesOf(creator, taskId)).toEqual([]);
      await expectRefusal(await open(creator, taskId, id, bindings), 404, 'ATTACHMENT_NOT_FOUND');
      expect(google.paths()).toHaveLength(1);
      expect(await isRemembered(id)).toBe(true);
    },
  );
});

describe('a task with files', () => {
  it('tells the schedule how many it has', async () => {
    const creator = await addStaff();
    const taskId = await addTask({ startDate: '2031-01-05', createdBy: creator });
    const none = await addTask({ startDate: '2031-01-05', createdBy: creator });
    await attached(await attach(creator, taskId));
    await attached(await attach(creator, taskId));
    await addAttachment({ taskId, uploadedBy: creator, status: 'uploading' });
    await addAttachment({ taskId, uploadedBy: creator, removedAt: '2031-01-01' });

    const response = await get('/api/tasks?month=2031-01', await signInAs(creator));
    const { tasks } = monthScheduleResponseSchema.parse(await response.json());
    expect(tasks.map(({ id, attachmentCount }) => [id, attachmentCount])).toEqual([
      [taskId, 2],
      [none, 0],
    ]);
  });

  it('takes them along to the trash of Drive when it is deleted, and names them in its copy', async () => {
    const google = fakeGoogle();
    const { bindings } = google;
    const manager = await addStaff({ roles: ['schedule_manager'] });
    const taskId = await addTask({ startDate: '2027-01-05' });
    const ids: number[] = [];
    for (const fileName of ['หนึ่ง.pdf', 'สอง.pdf', 'เอาออกแล้ว.pdf']) {
      ids.push((await attached(await attach(manager, taskId, { fileName, bindings }))).id);
    }
    await expectTakenOut(await takeOut(manager, taskId, ids[2]!, bindings));
    await untilTrashed(ids[2]!);

    await expectTakenOut(await deleteTask(manager, taskId, bindings));

    await expectRefusal(await open(manager, taskId, ids[0]!, bindings), 404, 'TASK_NOT_FOUND');
    await untilForgotten(ids[0]!, ids[1]!);
    // Left for the clean-up that comes after its 30 days.
    await untilTrashed(ids[2]!);
    expect(google.paths()).toEqual([]);
    expect(trashingsOf(google)).toEqual(['PATCH', 'PATCH', 'PATCH']);
    expect((await historyOf('task', taskId)).at(-1)).toMatchObject({
      action: 'task.delete',
      before: { fileNames: ['หนึ่ง.pdf', 'สอง.pdf'] },
    });
  });

  it('is deleted while Google Drive does not work, and leaves its files for a later clean-up', async () => {
    const logged = silenceErrors();
    const google = fakeGoogle();
    const { bindings } = google;
    const manager = await addStaff({ roles: ['schedule_manager'] });
    const taskId = await addTask({ startDate: '2027-01-05' });
    const { id } = await attached(await attach(manager, taskId, { bindings }));
    google.trouble = 'refusesTrash';

    await expectTakenOut(await deleteTask(manager, taskId, bindings));
    await vi.waitFor(() =>
      expect(logged).toHaveBeenCalledWith(
        `Attachment ${id} is left for a later clean-up`,
        expect.any(Error),
      ),
    );
    await expectRefusal(await open(manager, taskId, id, bindings), 404, 'TASK_NOT_FOUND');
    expect(await isRemembered(id)).toBe(true);
  });

  it('is not deleted together with a file that came after the person confirmed', async () => {
    const manager = await addStaff({ roles: ['schedule_manager'] });
    const taskId = await addTask({ startDate: '2027-01-05' });
    const cookie = await signInAs(manager);
    const seen = await get(`/api/tasks/${taskId}`, cookie);
    const { updatedAt } = taskResponseSchema.parse(await seen.json()).task;
    await attached(await attach(manager, taskId));
    const bindings = envWithOverlap(async () => {
      await attached(await attach(manager, taskId));
    });
    await expectRefusal(await deleteTask(manager, taskId, bindings), 409, 'CHANGED_MEANWHILE');

    // From a page that was open before there was any file, or that does not say how many it shows.
    for (const count of ['&fileCount=0', '&fileCount=1', '']) {
      const path = `/api/tasks/${taskId}?updatedAt=${updatedAt}${count}`;
      const response = await sendJson('DELETE', path, undefined, { cookie });
      await expectRefusal(response, 409, 'CHANGED_MEANWHILE');
    }
    expect(await filesOf(manager, taskId)).toHaveLength(2);
  });

  it('keeps them when someone else changed it before it was deleted', async () => {
    const manager = await addStaff({ roles: ['schedule_manager'] });
    const taskId = await addTask({ startDate: '2027-01-05' });
    await attached(await attach(manager, taskId));
    const version = new URLSearchParams({ updatedAt: '2020-01-01T00:00:00.000Z' });
    const cookie = await signInAs(manager);
    const refused = await sendJson('DELETE', `/api/tasks/${taskId}?${version}`, undefined, {
      cookie,
    });
    await expectRefusal(refused, 409, 'CHANGED_MEANWHILE');
    expect(await filesOf(manager, taskId)).toHaveLength(1);
  });

  it('is not deleted with a copy that names a file someone just took out', async () => {
    const manager = await addStaff({ roles: ['schedule_manager'] });
    const taskId = await addTask({ startDate: '2027-01-05' });
    const { id } = await attached(await attach(manager, taskId));
    const bindings = envWithOverlap(async () => {
      await expectTakenOut(await takeOut(manager, taskId, id));
    });
    await expectRefusal(await deleteTask(manager, taskId, bindings), 409, 'CHANGED_MEANWHILE');

    await expectTakenOut(await deleteTask(manager, taskId));
    expect((await historyOf('task', taskId)).at(-1)).toMatchObject({ before: { fileNames: [] } });
  });

  it('has them in its history, which a schedule manager can narrow to files', async () => {
    const manager = await addStaff({ roles: ['schedule_manager'] });
    const cookie = await signInAs(manager);
    const added = await sendJson(
      'POST',
      '/api/tasks',
      { title: 'งานที่มีไฟล์', startDate: '2027-01-05', status: 'draft' },
      { cookie },
    );
    const { id: taskId } = (await added.json()) as { id: number };
    const { id } = await attached(await attach(manager, taskId));
    const read = async (path: string) => {
      const response = await get(`/api/audit${path}`, cookie);
      return changeListResponseSchema.parse(await response.json()).changes;
    };
    const actionsOf = async (path: string) =>
      (await read(path)).map(({ action, entityType, entityId }) => [action, entityType, entityId]);

    const attaching = ['attachment.create', 'task', taskId];
    const both = [attaching, ['task.create', 'task', taskId]];
    expect(await actionsOf(`/tasks/${taskId}`)).toEqual(both);
    expect(await actionsOf(`?actor=${manager}`)).toEqual(both);
    expect(await actionsOf(`?type=task&actor=${manager}`)).toEqual(both);
    expect(await actionsOf(`?type=attachment&actor=${manager}`)).toEqual([attaching]);
    expect((await actionsOf('?type=attachment'))[0]).toEqual(attaching);
    expect((await read(`?type=attachment`))[0]).toMatchObject({
      before: null,
      after: { fileName: 'แผนงาน.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length },
    });

    await expectTakenOut(await takeOut(manager, taskId, id));
    const takingOut = ['attachment.delete', 'task', taskId];
    expect(await actionsOf(`/tasks/${taskId}`)).toEqual([takingOut, ...both]);
    expect(await actionsOf(`?actor=${manager}`)).toEqual([takingOut, ...both]);
    expect(await actionsOf(`?type=attachment&actor=${manager}`)).toEqual([takingOut, attaching]);
    expect((await read(`?type=attachment`))[0]).toMatchObject({
      before: { fileName: 'แผนงาน.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length },
      after: null,
    });

    const path = `/api/tasks/${taskId}/attachments/${id}/restore`;
    expect((await sendJson('POST', path, undefined, { cookie })).status).toBe(200);
    const restoring = ['attachment.restore', 'task', taskId];
    const all = [restoring, takingOut, attaching];
    expect(await actionsOf(`/tasks/${taskId}`)).toEqual([restoring, takingOut, ...both]);
    expect(await actionsOf(`?type=attachment&actor=${manager}`)).toEqual(all);
  });
});
