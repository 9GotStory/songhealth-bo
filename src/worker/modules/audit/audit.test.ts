import { changedTypeSchema, changeListResponseSchema } from '@shared/schemas/audit';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../app';
import { errorCodeOf, get, sendJson, signInAs } from '../../test/client';
import { addStaff } from '../../test/staff';
import { addTask } from '../../test/tasks';

let adminId = 0;
let admin = '';

beforeAll(async () => {
  adminId = await addStaff({ roles: ['admin'] });
  admin = await signInAs(adminId);
});

async function read(query = '', cookie = admin) {
  const response = await get(`/api/audit${query}`, cookie);
  expect(response.status).toBe(200);
  return changeListResponseSchema.parse(await response.json());
}

const addDepartment = async (name: string, cookie = admin) => {
  const response = await sendJson('POST', '/api/staff/departments', { name }, { cookie });
  expect(response.status).toBe(201);
  const { category } = (await response.json()) as { category: { id: number } };
  return category.id;
};

describe('reading the history', () => {
  it('tells who did what to which item, when, and the values before and after, newest first', async () => {
    const id = await addDepartment('กลุ่มงานทดสอบ');
    const started = Date.now();
    await sendJson(
      'PATCH',
      `/api/staff/departments/${id}`,
      { name: 'กลุ่มงานชื่อใหม่', isActive: false },
      { cookie: admin },
    );

    const [renamed, added] = (await read()).changes;
    expect(renamed).toMatchObject({
      actor: { kind: 'staff', staffId: adminId },
      action: 'department.update',
      entityType: 'department',
      entityId: id,
      before: { name: 'กลุ่มงานทดสอบ', isActive: true },
      after: { name: 'กลุ่มงานชื่อใหม่', isActive: false },
      note: '',
    });
    expect(Math.abs(Date.parse(renamed?.occurredAt ?? '') - started)).toBeLessThan(60_000);
    expect(added).toMatchObject({
      action: 'department.create',
      entityId: id,
      before: null,
      after: { name: 'กลุ่มงานทดสอบ', isActive: true },
    });
  });
});

it('is closed to someone without a Role Grant, the history of one task included', async () => {
  const cookie = await signInAs(await addStaff());
  // What makes no sense is refused for the same reason, so nobody learns more.
  for (const path of ['', '?type=nonsense', '?type=task', '/tasks/1', '/tasks/x']) {
    const response = await get(`/api/audit${path}`, cookie);
    expect(response.status, path).toBe(403);
    expect(await errorCodeOf(response)).toBe('FORBIDDEN');
  }
});

/** Adds rows that no route can write yet, or faster than through one. */
const addRows = (count: number, { actor = adminId, after = {} as object } = {}) =>
  env.DB.batch(
    Array.from({ length: count }, () =>
      env.DB.prepare(
        `INSERT INTO audit_log (actor_kind, actor_staff_id, action, entity_type, entity_id, after_json)
         VALUES ('staff', ?1, 'department.create', 'department', '1', ?2)`,
      ).bind(actor, JSON.stringify(after)),
    ),
  );

describe('a long history', () => {
  it('comes 50 at a time, and nothing is repeated or skipped while more is added', async () => {
    const actor = await addStaff();
    await addRows(101, { actor });

    const first = await read(`?actor=${actor}`);
    expect(first.changes).toHaveLength(50);
    await addRows(3, { actor });
    const second = await read(`?actor=${actor}&before=${first.nextBefore}`);
    expect(second.changes).toHaveLength(50);
    const last = await read(`?actor=${actor}&before=${second.nextBefore}`);
    expect(last.changes).toHaveLength(1);
    expect(last.nextBefore).toBeNull();

    const ids = [first, second, last].flatMap(({ changes }) => changes.map(({ id }) => id));
    expect(new Set(ids).size).toBe(101);
    expect(ids).toEqual(ids.toSorted((a, b) => b - a));
  });

  it('offers nothing more when exactly one page is left', async () => {
    const actor = await addStaff();
    await addRows(50, { actor });
    const page = await read(`?actor=${actor}`);
    expect(page.changes).toHaveLength(50);
    expect(page.nextBefore).toBeNull();
  });
});

describe('filters', () => {
  it('narrow the history by the kind of item, by who did it, and by both', async () => {
    const other = await signInAs(await addStaff({ roles: ['admin'] }));
    const actor = await addStaff({ roles: ['admin'] });
    const cookie = await signInAs(actor);
    const person = await addStaff();
    const mine = await addDepartment('ของผู้ทำคนนี้', cookie);
    const theirs = await addDepartment('ของผู้ทำอีกคน', other);
    await sendJson('PUT', `/api/staff/${person}/roles/schedule_manager`, undefined, { cookie });

    const found = async (query: string) =>
      (await read(query)).changes.map(({ action, entityId }) => `${action} ${entityId}`);

    expect(await found(`?actor=${actor}`)).toEqual([
      `role_grant.create ${person}`,
      `department.create ${mine}`,
    ]);
    expect(await found(`?actor=${actor}&type=department`)).toEqual([`department.create ${mine}`]);
    expect((await found('?type=department')).slice(0, 2)).toEqual([
      `department.create ${theirs}`,
      `department.create ${mine}`,
    ]);
    expect(await found(`?actor=${person}`)).toEqual([]);
  });

  it('find what the System Owner did, apart from what the system did by itself', async () => {
    const [byOwner] = await env.DB.batch<{ id: number }>(
      ['owner', 'system'].map((kind) =>
        env.DB.prepare(
          `INSERT INTO audit_log (actor_kind, action, entity_type, entity_id, after_json)
           VALUES (?1, 'role_grant.create', 'role_grant', '1', '{"role":"admin"}') RETURNING id`,
        ).bind(kind),
      ),
    );
    const id = byOwner?.results[0]?.id;

    expect((await read('?actor=owner')).changes).toMatchObject([{ id, actor: { kind: 'owner' } }]);
    expect((await read('?actor=owner&type=role_grant')).changes).toMatchObject([{ id }]);
    expect((await read('?actor=owner&type=department')).changes).toEqual([]);
  });

  it.each(['type=session', 'actor=someone', 'actor=0', 'before=-1', 'before=x'])(
    'refuse %s',
    async (query) => {
      const response = await get(`/api/audit?${query}`, admin);
      expect(response.status).toBe(400);
      expect(await errorCodeOf(response)).toBe('VALIDATION_ERROR');
    },
  );
});

it('gives every kind of change that the system records, with its values', async () => {
  const actor = await addStaff({ roles: ['admin', 'schedule_manager'] });
  const cookie = await signInAs(actor);
  const send = async (
    method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    path: string,
    body?: unknown,
  ) => {
    const response = await sendJson(method, `/api/staff${path}`, body, { cookie });
    expect(response.ok, `${method} ${path}`).toBe(true);
    return (await response.json()) as { staff: { id: number }; category: { id: number } };
  };

  const type = (await send('POST', '/employment-types', { name: 'ประเภททดสอบ' })).category.id;
  await send('PATCH', `/employment-types/${type}`, { afterId: null });
  const values = {
    code: 'HISTORY-1',
    prefix: 'นาง',
    firstName: 'ประวัติ',
    lastName: 'ทดสอบ',
    departmentId: null,
    position: 'เจ้าพนักงานธุรการ',
    assignedPositions: ['เลขานุการ', 'กรรมการ'],
    employmentTypeId: type,
    birthDate: '1990-02-28',
  };
  const person = (await send('POST', '', values)).staff.id;
  await send('PATCH', `/${person}`, { status: 'inactive', birthDate: null });
  await send('PUT', `/${person}/roles/admin`);
  await send('DELETE', `/${person}/roles/admin`);

  const task = {
    title: 'งานที่มีประวัติ',
    startDate: '2027-01-04',
    endDate: '2027-01-05',
    startTime: '09:00',
    endTime: null,
    location: 'ศาลาตัวอย่าง',
    description: 'รายละเอียด',
    status: 'draft',
    isAllStaff: false,
    assigneeIds: [actor],
  };
  const added = await sendJson('POST', '/api/tasks', task, { cookie });
  const { id: taskId } = (await added.json()) as { id: number };
  const versionNow = async () => {
    const response = await get(`/api/tasks/${taskId}`, cookie);
    return ((await response.json()) as { task: { updatedAt: string } }).task.updatedAt;
  };
  /** Changes the Task as it is now. */
  const changeTask = async (path: string, change: object) => {
    const body = { ...change, updatedAt: await versionNow() };
    const changed = await sendJson('PUT', `/api/tasks/${taskId}${path}`, body, { cookie });
    expect(changed.status).toBe(200);
  };
  const edited = { ...task, title: 'งานที่แก้แล้ว', assigneeIds: [person, actor] };
  await send('PATCH', `/${person}`, { status: 'active' });
  await changeTask('', edited);
  await changeTask('/status', { status: 'confirmed' });
  await changeTask('/status', { status: 'cancelled' });
  await changeTask('/status', { status: 'confirmed' });
  const version = new URLSearchParams({ updatedAt: await versionNow() });
  const deleted = await sendJson('DELETE', `/api/tasks/${taskId}?${version}`, undefined, {
    cookie,
  });
  expect(deleted.status).toBe(204);

  const { changes } = await read(`?actor=${actor}`);
  expect(changes.map(({ action, entityId, before, after }) => [action, entityId, before, after]))
    // Newest first.
    .toEqual([
      [
        'task.delete',
        taskId,
        { ...edited, status: 'confirmed', creatorId: actor, fileNames: [] },
        null,
      ],
      [
        'task.restore',
        taskId,
        { ...edited, status: 'cancelled' },
        { ...edited, status: 'confirmed' },
      ],
      [
        'task.cancel',
        taskId,
        { ...edited, status: 'confirmed' },
        { ...edited, status: 'cancelled' },
      ],
      ['task.confirm', taskId, edited, { ...edited, status: 'confirmed' }],
      ['task.update', taskId, task, edited],
      [
        'staff.update',
        person,
        { ...values, status: 'inactive', birthDate: null },
        { ...values, status: 'active', birthDate: null },
      ],
      ['task.create', taskId, null, task],
      ['role_grant.delete', person, { role: 'admin' }, null],
      ['role_grant.create', person, null, { role: 'admin' }],
      [
        'staff.update',
        person,
        { ...values, status: 'active' },
        { ...values, status: 'inactive', birthDate: null },
      ],
      ['staff.create', person, null, { ...values, status: 'active' }],
      [
        'employment_type.update',
        type,
        { name: 'ประเภททดสอบ', isActive: true, position: 2 },
        { name: 'ประเภททดสอบ', isActive: true, position: 1 },
      ],
      ['employment_type.create', type, null, { name: 'ประเภททดสอบ', isActive: true }],
    ]);
});

/** Adds a Task as this person, and returns its id. */
async function newTask(title: string, cookie: string) {
  const task = { title, startDate: '2027-02-01', status: 'draft' };
  const response = await sendJson('POST', '/api/tasks', task, { cookie });
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: number }).id;
}

/** Changes the Task as it is now. */
async function onTask(id: number, cookie: string, action: 'confirm' | 'delete') {
  const seen = (await (await get(`/api/tasks/${id}`, cookie)).json()) as {
    task: { updatedAt: string };
  };
  const { updatedAt } = seen.task;
  const response =
    action === 'confirm'
      ? await sendJson(
          'PUT',
          `/api/tasks/${id}/status`,
          { status: 'confirmed', updatedAt },
          { cookie },
        )
      : await sendJson(
          'DELETE',
          `/api/tasks/${id}?${new URLSearchParams({ updatedAt })}`,
          undefined,
          { cookie },
        );
  expect(response.ok).toBe(true);
}

describe('for a schedule manager who is not an admin', () => {
  it('holds what happened to tasks alone, deleted ones with their copy, whatever is asked', async () => {
    const creator = await addStaff();
    const byCreator = await signInAs(creator);
    const manager = await signInAs(await addStaff({ roles: ['schedule_manager'] }));
    const id = await newTask('งานที่จะถูกลบ', byCreator);
    await onTask(id, byCreator, 'confirm');
    await onTask(id, manager, 'delete');
    await addDepartment('เรื่องของ admin');

    const { changes } = await read('', manager);
    expect(new Set(changes.map(({ entityType }) => entityType))).toEqual(new Set(['task']));
    expect(changes.slice(0, 3)).toMatchObject([
      {
        action: 'task.delete',
        entityId: id,
        before: { title: 'งานที่จะถูกลบ', status: 'confirmed', creatorId: creator },
      },
      { action: 'task.confirm', entityId: id },
      { action: 'task.create', entityId: id },
    ]);
    expect(await read('?type=task', manager)).toEqual(await read('', manager));
    expect((await read(`?actor=${creator}`, manager)).changes).toHaveLength(2);

    for (const type of changedTypeSchema.exclude(['task']).options) {
      for (const query of [`?type=${type}`, `?type=${type}&actor=${adminId}`]) {
        expect(await read(query, manager), query).toEqual({ changes: [], nextBefore: null });
      }
    }
    expect((await read(`?actor=${adminId}`, manager)).changes).toEqual([]);
  });

  it('is closed again from the first request after the Role Grant is taken away', async () => {
    const person = await addStaff({ roles: ['schedule_manager'] });
    const cookie = await signInAs(person);
    const paths = ['/api/audit', '/api/audit/tasks/1', '/api/staff/names'];
    for (const path of paths) {
      expect((await get(path, cookie)).status, path).toBe(200);
    }

    const grant = `/api/staff/${person}/roles/schedule_manager`;
    expect((await sendJson('DELETE', grant, undefined, { cookie: admin })).status).toBe(200);
    for (const path of paths) {
      expect((await get(path, cookie)).status, path).toBe(403);
    }
  });
});

describe('the history of one task', () => {
  it('holds that task alone, newest first, for a schedule manager and an admin', async () => {
    const creator = await signInAs(await addStaff());
    const manager = await signInAs(await addStaff({ roles: ['schedule_manager'] }));
    const [id, other] = [await newTask('งานนี้', creator), await newTask('งานอื่น', creator)];
    await onTask(id, creator, 'confirm');
    await onTask(other, creator, 'confirm');
    // Another kind of item with the same number.
    await env.DB.prepare(
      `INSERT INTO audit_log (actor_kind, actor_staff_id, action, entity_type, entity_id, after_json)
       VALUES ('staff', ?1, 'department.create', 'department', ?2, '{}')`,
    )
      .bind(adminId, String(id))
      .run();

    for (const cookie of [manager, admin]) {
      expect((await read(`/tasks/${id}`, cookie)).changes).toMatchObject([
        { action: 'task.confirm', entityId: id },
        { action: 'task.create', entityId: id },
      ]);
    }
    await onTask(id, manager, 'delete');
    expect((await read(`/tasks/${id}`, manager)).changes[0]).toMatchObject({
      action: 'task.delete',
    });
  });

  it('is refused to whoever created the task and to its assignees', async () => {
    const [creator, assignee] = [await addStaff(), await addStaff()];
    const id = await addTask({
      startDate: '2027-02-02',
      createdBy: creator,
      assignees: [assignee],
    });
    for (const person of [creator, assignee]) {
      const response = await get(`/api/audit/tasks/${id}`, await signInAs(person));
      expect(response.status).toBe(403);
      expect(await errorCodeOf(response)).toBe('FORBIDDEN');
    }
  });

  it('comes 50 at a time, and is empty for a task that nothing has happened to', async () => {
    const actor = await addStaff();
    await env.DB.batch(
      Array.from({ length: 51 }, () =>
        env.DB.prepare(
          `INSERT INTO audit_log (actor_kind, actor_staff_id, action, entity_type, entity_id, after_json)
           VALUES ('staff', ?1, 'task.create', 'task', '900001', '{}')`,
        ).bind(actor),
      ),
    );

    const first = await read('/tasks/900001');
    expect(first.changes).toHaveLength(50);
    const last = await read(`/tasks/900001?before=${first.nextBefore}`);
    expect(last.changes).toHaveLength(1);
    expect(last.nextBefore).toBeNull();
    expect(await read('/tasks/900002')).toEqual({ changes: [], nextBefore: null });
  });

  it.each(['/tasks/x', '/tasks/0', '/tasks/1?before=x'])('refuses %s', async (path) => {
    const response = await get(`/api/audit${path}`, admin);
    expect(response.status).toBe(400);
    expect(await errorCodeOf(response)).toBe('VALIDATION_ERROR');
  });
});

describe('secrets', () => {
  it('stay out, even when a row was written with one', async () => {
    const actor = await addStaff();
    await addRows(1, {
      actor,
      after: {
        name: 'กลุ่มงานที่แสดงได้',
        token: 'secret-token',
        token_hash: 'secret-hash',
        sessionHash: 'secret-session',
        lineUserId: 'secret-line-account',
        nested: { password: 'secret-password' },
      },
    });

    const response = await get(`/api/audit?actor=${actor}`, admin);
    const text = await response.text();
    expect(text).toContain('กลุ่มงานที่แสดงได้');
    expect(text).not.toContain('secret');
  });

  it('of a real session are nowhere in the whole history', async () => {
    const person = await addStaff({ roles: ['admin'] });
    const cookie = await signInAs(person);
    await addDepartment('ก่อนออกจากระบบ', cookie);
    const { results } = await env.DB.prepare(
      'SELECT token_hash AS hash FROM sessions WHERE staff_id = ?1',
    )
      .bind(person)
      .all<{ hash: string }>();
    expect(results).toHaveLength(1);
    await sendJson('POST', '/api/auth/sign-out', undefined, { cookie });

    const text = await (await get('/api/audit', admin)).text();
    expect(text).toContain('ก่อนออกจากระบบ');
    expect(text).not.toContain(results[0]?.hash);
    expect(text).not.toContain(cookie.split('=')[1]);
  });
});

it('has no route that changes or deletes it', async () => {
  const before = await read();
  const id = before.changes[0]?.id;

  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
    for (const path of ['/api/audit', `/api/audit/${id}`]) {
      const response = await sendJson(method, path, { note: 'แก้แล้ว' }, { cookie: admin });
      expect(response.status, `${method} ${path}`).toBe(404);
    }
  }
  const routes = app.routes.filter(({ path }) => path.startsWith('/api/audit'));
  // `ALL` entries are middleware.
  expect(routes.filter(({ method }) => !['ALL', 'GET'].includes(method))).toEqual([]);
  expect(await read()).toEqual(before);
});
