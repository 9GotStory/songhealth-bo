import { attachmentLinkResponseSchema } from '@shared/schemas/attachments';
import { taskResponseSchema } from '@shared/schemas/tasks';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../app';
import { addAttachment } from '../../test/attachments';
import { historyLength } from '../../test/audit';
import { errorCodeOf, get, sendJson, signInAs } from '../../test/client';
import { fakeGoogle } from '../../test/google-drive';
import { addLineBinding } from '../../test/line';
import { envWithOverlap } from '../../test/overlap';
import { addStaff } from '../../test/staff';
import { addTask } from '../../test/tasks';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const CONTENT = new TextEncoder().encode('%PDF-1.7 a document that no one wrote');
const FILE_NAME = "แผน 'ก' (1).pdf";

type TaskValues = Partial<Parameters<typeof addTask>[0]>;
type FileValues = Partial<Parameters<typeof addAttachment>[0]>;

/** A task with one file that Drive holds, and its creator, who is signed in. */
async function taskWithFile({ task, file }: { task?: TaskValues; file?: FileValues } = {}) {
  const google = fakeGoogle();
  const creator = await addStaff();
  const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator, ...task });
  const driveFileId = `linked-file-${taskId}`;
  const id = await addAttachment({
    taskId,
    uploadedBy: creator,
    driveFileId,
    fileName: FILE_NAME,
    ...file,
  });
  const drive = { name: '', mimeType: '', parents: [], trashed: false, content: CONTENT };
  google.files.set(driveFileId, drive);
  return { google, creator, cookie: await signInAs(creator), taskId, id, driveFileId };
}

type Linked = Pick<Awaited<ReturnType<typeof taskWithFile>>, 'google' | 'cookie' | 'taskId' | 'id'>;

const askForLink = ({ google, cookie, taskId, id }: Linked) =>
  sendJson('POST', `/api/tasks/${taskId}/attachments/${id}/links`, undefined, {
    cookie,
    bindings: google.bindings,
  });

/** The address of a new link, as the page of the task gets it. */
async function linkTo(linked: Linked) {
  const response = await askForLink(linked);
  expect(response.status).toBe(201);
  const body: unknown = await response.json();
  expect(attachmentLinkResponseSchema.parse(body)).toEqual(body);
  return attachmentLinkResponseSchema.parse(body).path;
}

/** As the phone's own browser does, which holds no session. */
const follow = (path: string, { google }: Pick<Linked, 'google'>) => get(path, '', google.bindings);

describe('an Attachment Link', () => {
  it('downloads the whole file by its own name without a session, as often as asked', async () => {
    const linked = await taskWithFile();
    const path = await linkTo(linked);
    const direct = await get(
      `/api/tasks/${linked.taskId}/attachments/${linked.id}`,
      linked.cookie,
      linked.google.bindings,
    );

    // The second time with what LIFF adds to the address on an iPhone.
    for (const address of [path, `${path}?is_liff_external_open_window=true`]) {
      const response = await follow(address, linked);
      expect(response.status).toBe(200);
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(CONTENT);
      expect(response.headers.get('content-disposition')).toBe(
        "attachment; filename*=UTF-8''%E0%B9%81%E0%B8%9C%E0%B8%99%20%27%E0%B8%81%27%20%281%29.pdf",
      );
      expect([...response.headers]).toEqual([...direct.headers]);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
    }
    await direct.body?.cancel();
  });

  it('is kept only as a hash, and forgotten once it has expired and another is made', async () => {
    vi.useFakeTimers({ now: new Date('2027-01-04T03:00:00Z'), toFake: ['Date'] });
    const linked = await taskWithFile();
    const token = (await linkTo(linked)).split('/').at(-1) ?? '';
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    const rows = async () => (await env.DB.prepare('SELECT * FROM attachment_links').all()).results;
    const [first] = await rows();
    expect(first).toMatchObject({ attachment_id: linked.id });
    expect(JSON.stringify(first)).not.toContain(token);

    vi.setSystemTime(new Date('2027-01-04T03:05:00Z'));
    await linkTo(linked);
    const left = await rows();
    expect(left).toHaveLength(1);
    expect(left).not.toContainEqual(first);
  });

  it('leaves nothing in the history, neither when made nor when opened', async () => {
    const linked = await taskWithFile();
    const before = await historyLength();
    await (await follow(await linkTo(linked), linked)).arrayBuffer();
    expect(await historyLength()).toBe(before);
  });

  it('leaves the lasting address of the file closed without a session', async () => {
    const linked = await taskWithFile();
    await linkTo(linked);
    const response = await follow(`/api/tasks/${linked.taskId}/attachments/${linked.id}`, linked);
    await expectRefusal(response, 401, 'UNAUTHENTICATED');
  });

  it('says that Drive has a problem, on a page without the name of the file or the task', async () => {
    const linked = await taskWithFile();
    const path = await linkTo(linked);
    linked.google.trouble = 'refusesAccess';
    const down = await pageOf(await follow(path, linked));
    linked.google.trouble = undefined;
    linked.google.files.delete(linked.driveFileId);
    const gone = await pageOf(await follow(path, linked));

    expect(down.status).toBe(503);
    expect(gone).toEqual(down);
    expect(down).not.toEqual(await neverExisted());
  });
});

async function expectRefusal(response: Response, status: number, code: string) {
  expect({ status: response.status, code: await errorCodeOf(response) }).toEqual({ status, code });
}

/** What a person gets in place of a file. */
async function pageOf(response: Response) {
  const text = await response.text();
  for (const secret of ['แผน', 'งานทดสอบ', '%E0']) {
    expect(text).not.toContain(secret);
  }
  return { status: response.status, headers: [...response.headers], text };
}

const neverExisted = async () => pageOf(await get(`/api/tasks/attachment-links/${'0'.repeat(64)}`));

describe('an Attachment Link is over', () => {
  /** Deletes the task as it is now. */
  async function deleteTask({ google, taskId }: Linked) {
    const cookie = await signInAs(await addStaff({ roles: ['schedule_manager'] }));
    const seen = await get(`/api/tasks/${taskId}`, cookie);
    const { updatedAt, attachments } = taskResponseSchema.parse(await seen.json()).task;
    const version = new URLSearchParams({ updatedAt, fileCount: String(attachments.length) });
    const options = { cookie, bindings: google.bindings };
    return sendJson('DELETE', `/api/tasks/${taskId}?${version}`, undefined, options);
  }

  type Whole = Awaited<ReturnType<typeof taskWithFile>>;

  it.each<[string, (linked: Whole) => unknown]>([
    ['after five minutes', () => vi.setSystemTime(new Date('2027-01-04T03:05:00Z'))],
    [
      'when they sign out',
      async ({ cookie }) => {
        const response = await sendJson('POST', '/api/auth/sign-out', undefined, { cookie });
        expect(response.status).toBe(204);
      },
    ],
    [
      'when their session expires',
      ({ creator }) =>
        env.DB.prepare('UPDATE sessions SET expires_at = ?2 WHERE staff_id = ?1')
          .bind(creator, '2027-01-04T03:04:59.000Z')
          .run(),
    ],
    [
      'when they no longer work here',
      ({ creator }) =>
        env.DB.prepare("UPDATE staff SET status = 'inactive' WHERE id = ?1").bind(creator).run(),
    ],
    [
      'when their LINE Binding is revoked',
      async ({ creator }) => {
        const id = await addLineBinding({
          lineUserId: 'U-linked',
          staffId: creator,
          status: 'approved',
        });
        const cookie = await signInAs(await addStaff({ roles: ['admin'] }));
        const path = `/api/auth/line-bindings/${id}/revoke`;
        expect((await sendJson('POST', path, { note: '' }, { cookie })).status).toBe(200);
      },
    ],
    [
      'when the file is taken out, even while Drive is out of reach',
      async ({ google, cookie, taskId, id }) => {
        google.trouble = 'refusesTrash';
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const options = { cookie, bindings: google.bindings };
        const path = `/api/tasks/${taskId}/attachments/${id}`;
        expect((await sendJson('DELETE', path, undefined, options)).status).toBe(204);
      },
    ],
    [
      'when the task is deleted',
      async (linked) => expect((await deleteTask(linked)).status).toBe(204),
    ],
    [
      'when they no longer see the task',
      async ({ taskId }) => {
        const other = await addStaff();
        await env.DB.prepare(
          "UPDATE tasks SET status = 'draft', created_by_staff_id = ?2 WHERE id = ?1",
        )
          .bind(taskId, other)
          .run();
      },
    ],
  ])('%s, without telling why', async (_name, end) => {
    vi.useFakeTimers({ now: new Date('2027-01-04T03:00:00Z'), toFake: ['Date'] });
    const linked = await taskWithFile();
    const path = await linkTo(linked);
    vi.setSystemTime(new Date('2027-01-04T03:04:59Z'));
    const opened = await follow(path, linked);
    expect(opened.status).toBe(200);
    await opened.body?.cancel();

    await end(linked);

    const page = await pageOf(await follow(path, linked));
    expect(page.status).toBe(404);
    expect(page).toEqual(await neverExisted());
  });

  it.each(['1', 'ก', `${'0'.repeat(64)}0`])('when its address is altered to %s', async (token) => {
    const response = await get(`/api/tasks/attachment-links/${encodeURIComponent(token)}`);
    expect(await pageOf(response)).toEqual(await neverExisted());
  });
});

describe('the page in place of a file', () => {
  it('is a Thai page that says where to go back to, and runs nothing', async () => {
    const response = await get(`/api/tasks/attachment-links/${'0'.repeat(64)}`);
    expect(response.headers.get('content-type')).toBe('text/html; charset=UTF-8');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('content-security-policy')).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    );
    const { text } = await pageOf(response);
    expect(text).toContain('<html lang="th">');
    expect(text).toContain('<h1>ลิงก์นี้ใช้ไม่ได้แล้ว</h1>');
    expect(text).toContain('สำนักงานสาธารณสุข<span class="whole">อำเภอสอง</span>');
    expect(text).toContain('กลับไปที่ LINE แล้วแตะชื่อไฟล์อีกครั้ง');
    expect(text).not.toContain('<script');
  });

  it('says so when only Drive has a problem', async () => {
    const linked = await taskWithFile();
    const path = await linkTo(linked);
    linked.google.files.delete(linked.driveFileId);
    const { text } = await pageOf(await follow(path, linked));
    expect(text).toContain('<h1>เปิดไฟล์ไม่ได้ในขณะนี้</h1>');
    expect(text).toContain('กลับไปที่ LINE แล้วแตะชื่อไฟล์อีกครั้ง');
  });
});

describe('a link is refused', () => {
  it('without a session, and to a page of another site', async () => {
    const linked = await taskWithFile();
    await expectRefusal(await askForLink({ ...linked, cookie: '' }), 401, 'UNAUTHENTICATED');

    const elsewhere = await app.request(
      `/api/tasks/${linked.taskId}/attachments/${linked.id}/links`,
      { method: 'POST', headers: { origin: 'https://example.com', cookie: linked.cookie } },
      linked.google.bindings,
    );
    expect(elsewhere.status).toBe(403);
    expect(linked.google.requests).toEqual([]);
  });

  it('to someone who signs out while Drive is asked for the file', async () => {
    const linked = await taskWithFile();
    const { cookie, google } = linked;
    const { DB } = envWithOverlap(async () => {
      await sendJson('POST', '/api/auth/sign-out', undefined, { cookie });
    });
    const bindings = { ...google.bindings, DB };
    const response = await askForLink({ ...linked, google: { ...google, bindings } });
    await expectRefusal(response, 401, 'UNAUTHENTICATED');
  });

  it('for a draft of someone else, and for a file of another task', async () => {
    const linked = await taskWithFile({ task: { status: 'draft' } });
    const cookie = await signInAs(await addStaff());
    await expectRefusal(await askForLink({ ...linked, cookie }), 404, 'TASK_NOT_FOUND');

    const taskId = await addTask({ startDate: '2027-01-05', createdBy: linked.creator });
    await expectRefusal(await askForLink({ ...linked, taskId }), 404, 'ATTACHMENT_NOT_FOUND');
    expect(linked.google.requests).toEqual([]);
  });

  it('for a picture, which opens in the page', async () => {
    const linked = await taskWithFile({ file: { fileName: 'a.png', mimeType: 'image/png' } });
    await expectRefusal(await askForLink(linked), 409, 'ATTACHMENT_IS_PICTURE');
    expect(linked.google.requests).toEqual([]);
  });

  it('for a file that Drive no longer has, or while Drive is out of reach', async () => {
    const linked = await taskWithFile();
    linked.google.trouble = 'refusesToken';
    await expectRefusal(await askForLink(linked), 503, 'DRIVE_UNAVAILABLE');
    linked.google.trouble = undefined;
    linked.google.files.delete(linked.driveFileId);
    await expectRefusal(await askForLink(linked), 404, 'ATTACHMENT_NOT_IN_DRIVE');
  });
});
