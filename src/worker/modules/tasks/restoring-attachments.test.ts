import { attachmentResponseSchema, type AttachmentValues } from '@shared/schemas/attachments';
import { taskResponseSchema } from '@shared/schemas/tasks';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addAttachment } from '../../test/attachments';
import { historyOf, withoutHistory } from '../../test/audit';
import { expectRefusal, get, sendJson, signInAs } from '../../test/client';
import { fakeGoogle, inNoTime, silenceErrors, type FakeGoogle } from '../../test/google-drive';
import { addStaff } from '../../test/staff';
import { addTask } from '../../test/tasks';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const CONTENT = new TextEncoder().encode('%PDF-1.7 a document that no one wrote');

/** Puts a file in a task and in Drive, as an upload leaves it. */
async function addFile(
  { files }: FakeGoogle,
  values: { taskId: number; uploadedBy: number; fileName?: string },
) {
  const driveFileId = `restored-file-${crypto.randomUUID()}`;
  const { fileName = 'แผนงาน.pdf' } = values;
  files.set(driveFileId, {
    name: fileName,
    mimeType: 'application/pdf',
    parents: [],
    trashed: false,
    content: CONTENT,
  });
  const id = await addAttachment({ sizeBytes: CONTENT.length, ...values, fileName, driveFileId });
  return { id, drive: files.get(driveFileId)! };
}

const pathOf = (taskId: number, id: number) => `/api/tasks/${taskId}/attachments/${id}`;

/** The task as this person sees it. */
async function seenBy(staffId: number, taskId: number) {
  const response = await get(`/api/tasks/${taskId}`, await signInAs(staffId));
  return taskResponseSchema.parse(await response.json()).task;
}

const takeOut = async (staffId: number, taskId: number, id: number, bindings = env) => {
  const cookie = await signInAs(staffId);
  const response = await sendJson('DELETE', pathOf(taskId, id), undefined, { cookie, bindings });
  expect(response.status).toBe(204);
};

const restore = async (staffId: number, taskId: number, id: number, bindings = env) =>
  sendJson('POST', `${pathOf(taskId, id)}/restore`, undefined, {
    cookie: await signInAs(staffId),
    bindings,
  });

async function restored(response: Response) {
  expect(response.status).toBe(200);
  const body: unknown = await response.json();
  const parsed = attachmentResponseSchema.parse(body);
  expect(body).toEqual(parsed);
  return parsed.attachment;
}

const removedFor = async (staffId: number, taskId: number) =>
  (await seenBy(staffId, taskId)).removedAttachments.map(({ id }) => id);

const actionsOf = async (taskId: number) =>
  (await historyOf('task', taskId)).map(({ action }) => action);

const setStatus = (taskId: number, status: string) =>
  env.DB.prepare('UPDATE tasks SET status = ?1 WHERE id = ?2').bind(status, taskId).run();

/** When Drive had the file in its trash, as the later clean-up reads it. `undefined` without a row. */
const trashedAt = async (id: number) =>
  (
    await env.DB.prepare('SELECT trashed_at FROM task_attachments WHERE id = ?1')
      .bind(id)
      .first<{ trashed_at: string | null }>()
  )?.trashed_at;

const untilTrashed = (id: number) =>
  vi.waitFor(async () => expect(await trashedAt(id)).toEqual(expect.any(String)));

const daysAgo = (days: number, ms = 0) =>
  new Date(Date.now() - days * 24 * 60 * 60 * 1000 + ms).toISOString();

/** A task of `creator` with one file, which they took out and Drive has in its trash. */
async function taskWithRemovedFile() {
  const google = fakeGoogle();
  const creator = await addStaff();
  const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
  const { id, drive } = await addFile(google, { taskId, uploadedBy: creator });
  await takeOut(creator, taskId, id, google.bindings);
  await untilTrashed(id);
  return { google, bindings: google.bindings, creator, taskId, id, drive };
}

/** Something to wait for until a test lets it go on. */
function gate() {
  let open = () => undefined as void;
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { open, opened };
}

const VALUES: AttachmentValues = {
  fileName: 'แผนงาน.pdf',
  mimeType: 'application/pdf',
  sizeBytes: CONTENT.length,
};

describe('restoring a file', () => {
  it('brings it back to its place, out of the trash, and records it once', async () => {
    const google = fakeGoogle();
    const { bindings } = google;
    const creator = await addStaff({ firstName: 'ผู้สร้าง' });
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    const { id, drive } = await addFile(google, { taskId, uploadedBy: creator });
    const { id: later } = await addFile(google, { taskId, uploadedBy: creator });
    const { updatedAt } = await seenBy(creator, taskId);

    await takeOut(creator, taskId, id, bindings);
    await vi.waitFor(() => expect(drive.trashed).toBe(true));
    const { removedAttachments } = await seenBy(creator, taskId);
    const removedAt = removedAttachments[0]!.removedAt;
    expect(removedAttachments).toEqual([
      {
        id,
        ...VALUES,
        removedBy: 'นายผู้สร้าง ทดสอบ',
        removedAt,
        restorableUntil: new Date(Date.parse(removedAt) + 2_592_000_000).toISOString(),
      },
    ]);

    const file = await restored(await restore(creator, taskId, id, bindings));

    expect(file).toEqual({ id, ...VALUES, isRemovable: true });
    expect(drive.trashed).toBe(false);
    const task = await seenBy(creator, taskId);
    expect(task.attachments.map((attachment) => attachment.id)).toEqual([id, later]);
    expect(task.removedAttachments).toEqual([]);
    // A form that is open can still be saved.
    expect(task.updatedAt).toBe(updatedAt);
    const opened = await get(pathOf(taskId, id), await signInAs(creator), bindings);
    expect(new Uint8Array(await opened.arrayBuffer())).toEqual(CONTENT);
    expect(await historyOf('task', taskId)).toEqual([
      { actor: creator, action: 'attachment.delete', before: VALUES, after: null },
      { actor: creator, action: 'attachment.restore', before: null, after: VALUES },
    ]);
  });
});

describe('the files that can come back', () => {
  it('are only told to, and restored by, whoever may take them out', async () => {
    const google = fakeGoogle();
    const { bindings } = google;
    const creator = await addStaff();
    const manager = await addStaff({ roles: ['schedule_manager'] });
    const others = [await addStaff(), await addStaff({ roles: ['admin'] })];
    const taskId = await addTask({
      startDate: '2027-01-05',
      createdBy: creator,
      assignees: others,
    });
    const own = await addFile(google, { taskId, uploadedBy: creator });
    const ofManager = await addFile(google, { taskId, uploadedBy: manager });
    // Whoever takes it out makes no difference.
    await takeOut(manager, taskId, own.id, bindings);
    await takeOut(manager, taskId, ofManager.id, bindings);

    expect(await removedFor(manager, taskId)).toEqual([ofManager.id, own.id]);
    expect(await removedFor(creator, taskId)).toEqual([own.id]);
    for (const staffId of others) {
      expect(await removedFor(staffId, taskId)).toEqual([]);
      const refused = await restore(staffId, taskId, own.id, bindings);
      await expectRefusal(refused, 403, 'FORBIDDEN');
    }
    await expectRefusal(await restore(creator, taskId, ofManager.id, bindings), 403, 'FORBIDDEN');

    await restored(await restore(creator, taskId, own.id, bindings));
    await restored(await restore(manager, taskId, ofManager.id, bindings));
  });

  it('of an Imported Task are for a schedule manager', async () => {
    const google = fakeGoogle();
    const [uploader, manager] = [await addStaff(), await addStaff({ roles: ['schedule_manager'] })];
    const taskId = await addTask({ startDate: '2027-01-05' });
    const { id } = await addFile(google, { taskId, uploadedBy: uploader });
    await takeOut(manager, taskId, id, google.bindings);

    expect(await removedFor(uploader, taskId)).toEqual([]);
    await expectRefusal(await restore(uploader, taskId, id, google.bindings), 403, 'FORBIDDEN');
    await restored(await restore(manager, taskId, id, google.bindings));
  });

  it('of a draft stay hidden with it, and are not found through another task', async () => {
    const google = fakeGoogle();
    const [creator, other] = [await addStaff(), await addStaff()];
    const draft = await addTask({ startDate: '2027-01-05', status: 'draft', createdBy: creator });
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: other });
    const { id } = await addFile(google, { taskId: draft, uploadedBy: creator });
    await takeOut(creator, draft, id, google.bindings);

    await expectRefusal(await restore(other, draft, id), 404, 'TASK_NOT_FOUND');
    for (const hidden of [id, 999_999]) {
      await expectRefusal(await restore(other, taskId, hidden), 404, 'ATTACHMENT_NOT_FOUND');
    }
  });

  it('tell of one that is in use or never arrived neither here nor there', async () => {
    const google = fakeGoogle();
    const creator = await addStaff();
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    const { id: inUse } = await addFile(google, { taskId, uploadedBy: creator });
    const file = { taskId, uploadedBy: creator, status: 'uploading' } as const;
    const failed = await addAttachment({ ...file, removedAt: daysAgo(1) });

    expect(await removedFor(creator, taskId)).toEqual([]);
    for (const id of [inUse, failed]) {
      const refused = await restore(creator, taskId, id, google.bindings);
      await expectRefusal(refused, 404, 'ATTACHMENT_NOT_FOUND');
    }
  });

  it('are there for 30 days, the last one taken out first', async () => {
    const google = fakeGoogle();
    const creator = await addStaff();
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    const add = (removedAt: string) =>
      addAttachment({ taskId, uploadedBy: creator, removedAt, trashedAt: removedAt });
    const overdue = await add(daysAgo(30));
    // A minute before the end, so that the test itself has time to run.
    const nearlyOverdue = await add(daysAgo(30, 60_000));
    const recent = await add(daysAgo(1));

    const { removedAttachments } = await seenBy(creator, taskId);
    expect(removedAttachments.map(({ id }) => id)).toEqual([recent, nearlyOverdue]);
    // Taken out before the system kept who did it.
    expect(removedAttachments[0]).toMatchObject({ removedBy: null });

    const refused = await restore(creator, taskId, overdue, google.bindings);
    await expectRefusal(refused, 404, 'ATTACHMENT_NOT_FOUND');
    expect(google.requests).toEqual([]);
  });

  it('can be taken out and restored again, and the 30 days start anew', async () => {
    const { bindings, creator, taskId, id } = await taskWithRemovedFile();
    await env.DB.prepare('UPDATE task_attachments SET removed_at = ?1 WHERE id = ?2')
      .bind(daysAgo(29), id)
      .run();
    await restored(await restore(creator, taskId, id, bindings));

    await takeOut(creator, taskId, id, bindings);
    await untilTrashed(id);
    const [again] = (await seenBy(creator, taskId)).removedAttachments;
    expect(again!.removedAt > daysAgo(0, -60_000)).toBe(true);
    await restored(await restore(creator, taskId, id, bindings));
    expect(await actionsOf(taskId)).toEqual([
      'attachment.delete',
      'attachment.restore',
      'attachment.delete',
      'attachment.restore',
    ]);
  });

  it('are gone with their task, and stay in the trash', async () => {
    const { bindings, taskId, id, drive } = await taskWithRemovedFile();
    const manager = await addStaff({ roles: ['schedule_manager'] });
    const { updatedAt } = await seenBy(manager, taskId);
    const version = new URLSearchParams({ updatedAt, fileCount: '0' });
    const cookie = await signInAs(manager);
    const options = { cookie, bindings };
    const deleted = await sendJson('DELETE', `/api/tasks/${taskId}?${version}`, undefined, options);
    expect(deleted.status).toBe(204);

    await expectRefusal(await restore(manager, taskId, id, bindings), 404, 'TASK_NOT_FOUND');
    expect(drive.trashed).toBe(true);
  });
});

describe('a file is not restored', () => {
  /** Fills the task but for `places`. */
  const fill = async (taskId: number, uploadedBy: number, places: number) => {
    for (let index = places; index < 10; index += 1) {
      // One that is still on its way takes a place too.
      await addAttachment({ taskId, uploadedBy, status: index === 9 ? 'uploading' : 'stored' });
    }
  };

  it('to a task that has 10, which is known before Google hears of it', async () => {
    const { google, bindings, creator, taskId, id } = await taskWithRemovedFile();
    await fill(taskId, creator, 0);
    google.requests.length = 0;

    const refused = await restore(creator, taskId, id, bindings);
    await expectRefusal(refused, 409, 'TOO_MANY_ATTACHMENTS');
    expect(google.requests).toEqual([]);
    expect(await removedFor(creator, taskId)).toEqual([id]);
  });

  it('to a cancelled task, which shows none until it is restored', async () => {
    const { google, bindings, creator, taskId, id } = await taskWithRemovedFile();
    await setStatus(taskId, 'cancelled');
    google.requests.length = 0;

    expect(await removedFor(creator, taskId)).toEqual([]);
    await expectRefusal(await restore(creator, taskId, id, bindings), 409, 'TASK_CANCELLED');
    expect(google.requests).toEqual([]);

    await setStatus(taskId, 'confirmed');
    expect(await removedFor(creator, taskId)).toEqual([id]);
    await restored(await restore(creator, taskId, id, bindings));
  });

  it.each<[string, number, string, (taskId: number, creator: number) => unknown]>([
    ['fills up', 409, 'TOO_MANY_ATTACHMENTS', (taskId, creator) => fill(taskId, creator, 0)],
    ['is cancelled', 409, 'TASK_CANCELLED', (taskId) => setStatus(taskId, 'cancelled')],
    [
      'is deleted',
      404,
      'TASK_NOT_FOUND',
      (taskId) => env.DB.prepare('DELETE FROM tasks WHERE id = ?1').bind(taskId).run(),
    ],
    [
      'has had it out for 30 days',
      404,
      'ATTACHMENT_NOT_FOUND',
      // It passes while Drive answers.
      () => vi.useFakeTimers({ now: Date.now() + 30 * 24 * 60 * 60 * 1000, toFake: ['Date'] }),
    ],
  ])('when its task %s meanwhile, and goes back to the trash', async (_what, status, code, end) => {
    const { google, bindings, creator, taskId, id, drive } = await taskWithRemovedFile();
    google.onUntrash = async () => {
      google.onUntrash = undefined;
      await end(taskId, creator);
    };

    await expectRefusal(await restore(creator, taskId, id, bindings), status, code);
    expect(drive.trashed).toBe(true);
    expect(await trashedAt(id)).toEqual(expect.any(String));
    expect(await actionsOf(taskId)).toEqual(['attachment.delete']);
  });

  it('when its history cannot be written, and goes back to the trash', async () => {
    const { bindings, creator, taskId, id, drive } = await taskWithRemovedFile();
    // `withoutHistory` puts the real `fetch` back once this is done.
    const response = await withoutHistory(() => restore(creator, taskId, id, bindings));
    expect(response.status).toBe(500);
    expect(drive.trashed).toBe(true);
    expect(await removedFor(creator, taskId)).toEqual([id]);
  });

  it('when it is gone from Drive for good, and then nobody is offered it again', async () => {
    const { google, bindings, creator, taskId, id } = await taskWithRemovedFile();
    google.files.clear();

    const refused = await restore(creator, taskId, id, bindings);
    await expectRefusal(refused, 404, 'ATTACHMENT_NOT_IN_DRIVE');
    expect(await seenBy(creator, taskId)).toMatchObject({
      attachments: [],
      removedAttachments: [],
    });
    await expectRefusal(await restore(creator, taskId, id, bindings), 404, 'ATTACHMENT_NOT_FOUND');
    expect(await actionsOf(taskId)).toEqual(['attachment.delete']);
  });

  it.each([
    'refusesToken',
    'refusesAccess',
    'refusesUntrash',
    'leavesInTrash',
    'isSilent',
    'stallsAnswer',
  ] as const)('while Google Drive does not work, and can be later: %s', async (trouble) => {
    silenceErrors();
    const { google, creator, taskId, id } = await taskWithRemovedFile();
    // Another refresh token, so that no access token is left over.
    google.bindings.GOOGLE_REFRESH_TOKEN = `${trouble}-${id}`;
    google.trouble = trouble;

    const refused = await inNoTime(() => restore(creator, taskId, id, google.bindings));
    await expectRefusal(refused, 503, 'DRIVE_UNAVAILABLE');
    expect(await seenBy(creator, taskId)).toMatchObject({
      attachments: [],
      removedAttachments: [{ id }],
    });
    // Nobody knows where it is now, so the later clean-up must move it to the trash once more.
    expect(await trashedAt(id)).toBeNull();

    google.trouble = undefined;
    await restored(await restore(creator, taskId, id, google.bindings));
  });
});

describe('restoring a file that was only just taken out', () => {
  it('works when it never got to the trash', async () => {
    const logged = silenceErrors();
    const google = fakeGoogle();
    const { bindings } = google;
    const creator = await addStaff();
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    const { id, drive } = await addFile(google, { taskId, uploadedBy: creator });
    google.trouble = 'refusesTrash';
    await takeOut(creator, taskId, id, bindings);
    await vi.waitFor(() =>
      expect(logged).toHaveBeenCalledWith(
        `Attachment ${id} is left for a later clean-up`,
        expect.any(Error),
      ),
    );

    expect(await trashedAt(id)).toBeNull();
    await restored(await restore(creator, taskId, id, bindings));
    expect(drive.trashed).toBe(false);
  });

  it.each(['beforeTrash', 'onTrash'] as const)(
    'leaves it out of the trash when moving it there ends last: %s',
    async (hook) => {
      const google = fakeGoogle();
      const { bindings } = google;
      const creator = await addStaff();
      const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
      const { id, drive } = await addFile(google, { taskId, uploadedBy: creator });
      const { open, opened } = gate();
      const reached = gate();
      google[hook] = () => {
        reached.open();
        return opened;
      };
      await takeOut(creator, taskId, id, bindings);
      await reached.opened;
      await restored(await restore(creator, taskId, id, bindings));

      const untrashed = gate();
      google.onUntrash = () => Promise.resolve(untrashed.open());
      open();
      await untrashed.opened;
      expect(drive.trashed).toBe(false);
      expect((await seenBy(creator, taskId)).attachments).toMatchObject([{ id }]);
    },
  );

  it('asks for it again when it got to the trash in between, before it says so', async () => {
    const google = fakeGoogle();
    const { bindings } = google;
    const creator = await addStaff();
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    const { id, drive } = await addFile(google, { taskId, uploadedBy: creator });
    const { open, opened } = gate();
    const reached = gate();
    google.beforeTrash = () => {
      reached.open();
      return opened;
    };
    google.onUntrash = async () => {
      google.onUntrash = undefined;
      open();
      await untilTrashed(id);
    };
    await takeOut(creator, taskId, id, bindings);
    await reached.opened;

    await restored(await restore(creator, taskId, id, bindings));
    expect(drive.trashed).toBe(false);
    expect(await actionsOf(taskId)).toEqual(['attachment.delete', 'attachment.restore']);
  });

  it('leaves it out of the trash when Google moves it there and then fails to say so', async () => {
    silenceErrors();
    const google = fakeGoogle();
    const { bindings } = google;
    const creator = await addStaff();
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    const { id, drive } = await addFile(google, { taskId, uploadedBy: creator });
    google.onTrash = async () => {
      await restored(await restore(creator, taskId, id, bindings));
      drive.trashed = true;
      throw new TypeError('Network connection lost.');
    };
    const untrashed = vi.fn(() => Promise.resolve());
    google.onUntrash = untrashed;
    await takeOut(creator, taskId, id, bindings);
    await vi.waitFor(() => expect(untrashed.mock.calls.length).toBeGreaterThan(2));
    expect(drive.trashed).toBe(false);
  });

  it('leaves it out of the trash when Google moved it there just before the task has it back', async () => {
    const logged = silenceErrors();
    const google = fakeGoogle();
    const { bindings } = google;
    const creator = await addStaff();
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    const { id, drive } = await addFile(google, { taskId, uploadedBy: creator });
    const { open, opened } = gate();
    const reached = gate();
    google.beforeTrash = () => {
      reached.open();
      return opened;
    };
    // Nobody hears that it is there.
    google.onTrash = () => Promise.reject(new TypeError('Network connection lost.'));
    google.onUntrash = async () => {
      google.onUntrash = undefined;
      open();
      await vi.waitFor(() => expect(logged).toHaveBeenCalled());
    };
    await takeOut(creator, taskId, id, bindings);
    await reached.opened;

    await restored(await restore(creator, taskId, id, bindings));
    expect(drive.trashed).toBe(false);
  });

  it('puts it back in the trash when its task was deleted before Google took it out', async () => {
    const { google, bindings, creator, taskId, id, drive } = await taskWithRemovedFile();
    const manager = await addStaff({ roles: ['schedule_manager'] });
    google.onUntrash = async () => {
      google.onUntrash = undefined;
      await restored(await restore(manager, taskId, id, bindings));
      const { updatedAt } = await seenBy(manager, taskId);
      const version = new URLSearchParams({ updatedAt, fileCount: '1' });
      const cookie = await signInAs(manager);
      const path = `/api/tasks/${taskId}?${version}`;
      expect((await sendJson('DELETE', path, undefined, { cookie, bindings })).status).toBe(204);
      await vi.waitFor(async () => expect(await trashedAt(id)).toBeUndefined());
      // The request of the first one lands only now.
      drive.trashed = false;
    };

    await expectRefusal(await restore(creator, taskId, id, bindings), 404, 'TASK_NOT_FOUND');
    expect(drive.trashed).toBe(true);
  });

  it('happens once when two people do it at once, and leaves the file in the task', async () => {
    const { google, bindings, creator, taskId, id, drive } = await taskWithRemovedFile();
    const manager = await addStaff({ roles: ['schedule_manager'] });
    google.onUntrash = async () => {
      google.onUntrash = undefined;
      await restored(await restore(manager, taskId, id, bindings));
    };

    const refused = await restore(creator, taskId, id, bindings);
    await expectRefusal(refused, 404, 'ATTACHMENT_NOT_FOUND');
    expect(drive.trashed).toBe(false);
    expect((await seenBy(creator, taskId)).attachments).toMatchObject([{ id }]);
    expect(await actionsOf(taskId)).toEqual(['attachment.delete', 'attachment.restore']);
  });
});

describe('a link to a file that was taken out', () => {
  it('does not open it again once the file is restored', async () => {
    const google = fakeGoogle();
    const { bindings } = google;
    const creator = await addStaff();
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    const { id } = await addFile(google, { taskId, uploadedBy: creator });
    const other = await addFile(google, { taskId, uploadedBy: creator });
    const cookie = await signInAs(creator);
    const linkTo = async (file: number) => {
      const path = `${pathOf(taskId, file)}/links`;
      const response = await sendJson('POST', path, undefined, { cookie, bindings });
      return ((await response.json()) as { path: string }).path;
    };
    const statusOf = async (path: string) => {
      const response = await get(path, '', bindings);
      await response.body?.cancel();
      return response.status;
    };
    const [link, linkToOther] = [await linkTo(id), await linkTo(other.id)];
    expect(await statusOf(link)).toBe(200);

    await takeOut(creator, taskId, id, bindings);
    await untilTrashed(id);
    await restored(await restore(creator, taskId, id, bindings));
    expect(await statusOf(link)).toBe(404);
    expect(await statusOf(linkToOther)).toBe(200);
    expect(await statusOf(await linkTo(id))).toBe(200);
  });
});

describe('a developer’s machine', () => {
  it('restores a file from memory, does not open it from its trash, and never calls Google', async () => {
    const { requests, bindings } = fakeGoogle({ appEnv: 'local' });
    const creator = await addStaff();
    const taskId = await addTask({ startDate: '2027-01-05', createdBy: creator });
    const file = { taskId, uploadedBy: creator, driveFileId: 'sample-document' };
    const id = await addAttachment({ ...file, sizeBytes: 306 });
    const open = async () => get(pathOf(taskId, id), await signInAs(creator), bindings);

    await takeOut(creator, taskId, id, bindings);
    await untilTrashed(id);
    // As if the task still had it.
    const setRemoved = (removedAt: string | null) =>
      env.DB.prepare('UPDATE task_attachments SET removed_at = ?1, trashed_at = NULL WHERE id = ?2')
        .bind(removedAt, id)
        .run();
    await setRemoved(null);
    await expectRefusal(await open(), 404, 'ATTACHMENT_NOT_IN_DRIVE');
    await setRemoved(daysAgo(0));

    await restored(await restore(creator, taskId, id, bindings));
    expect((await (await open()).arrayBuffer()).byteLength).toBe(306);
    expect(requests).toEqual([]);
  });
});
