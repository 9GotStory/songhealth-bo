import {
  locationListResponseSchema,
  monthScheduleResponseSchema,
  newTaskResponseSchema,
  taskResponseSchema,
} from '@shared/schemas/tasks';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { historyLength, historyOf, withoutHistory } from '../../test/audit';
import { errorCodeOf, get, sendJson, signInAs } from '../../test/client';
import { envWithOverlap } from '../../test/overlap';
import { addStaff } from '../../test/staff';
import { addTask } from '../../test/tasks';

/** The Schedule of one month as this Staff gets it. Each test has a month of its own. */
async function scheduleFor(staffId: number, month: string) {
  const response = await get(`/api/tasks?month=${month}`, await signInAs(staffId));
  expect(response.status).toBe(200);
  const body: unknown = await response.json();
  const schedule = monthScheduleResponseSchema.parse(body);
  // The schema drops what it does not name, so an answer with any other field differs from it.
  expect(body).toEqual(schedule);
  return schedule;
}

const titlesFor = async (staffId: number, month: string) =>
  (await scheduleFor(staffId, month)).tasks.map(({ title }) => title);

describe('the Schedule of a month', () => {
  it('holds every task with a day in that month, whenever it starts or ends', async () => {
    const add = (title: string, startDate: string, endDate?: string) =>
      addTask({ title, startDate, endDate });
    await add('จบวันสุดท้ายของเดือนก่อน', '2027-01-30', '2027-01-31');
    await add('เริ่มวันแรกของเดือนถัดไป', '2027-03-01');
    await add('วันสุดท้าย', '2027-02-28');
    await add('เริ่มเดือนก่อน', '2027-01-30', '2027-02-01');
    await add('จบเดือนถัดไป', '2027-02-28', '2027-03-02');
    await add('คลุมทั้งเดือน', '2027-01-31', '2027-03-01');
    await add('วันแรก', '2027-02-01');

    const titles = await titlesFor(await addStaff(), '2027-02');
    expect(titles.toSorted()).toEqual(
      ['เริ่มเดือนก่อน', 'คลุมทั้งเดือน', 'วันแรก', 'วันสุดท้าย', 'จบเดือนถัดไป'].toSorted(),
    );
  });

  it('tells everything about a task, with its people in the order given', async () => {
    const [creator, first, second] = [
      await addStaff({ firstName: 'ผู้สร้าง' }),
      await addStaff({ firstName: 'คนแรก' }),
      await addStaff({ firstName: 'ย้ายแล้ว', status: 'inactive' }),
    ];
    const id = await addTask({
      title: 'ประชุมประจำเดือน',
      startDate: '2027-04-05',
      endDate: '2027-04-06',
      startTime: '09:00',
      endTime: '12:00',
      location: 'ห้องประชุมชั้น 2',
      description: 'เตรียมผลงาน',
      createdBy: creator,
      assignees: [second, first],
    });

    const { tasks, isCut } = await scheduleFor(await addStaff(), '2027-04');
    expect(isCut).toBe(false);
    expect(tasks).toEqual([
      {
        id,
        title: 'ประชุมประจำเดือน',
        startDate: '2027-04-05',
        endDate: '2027-04-06',
        startTime: '09:00',
        endTime: '12:00',
        location: 'ห้องประชุมชั้น 2',
        description: 'เตรียมผลงาน',
        status: 'confirmed',
        isAllStaff: false,
        assignees: [
          { id: second, name: 'นายย้ายแล้ว ทดสอบ' },
          { id: first, name: 'นายคนแรก ทดสอบ' },
        ],
        creator: { id: creator, name: 'นายผู้สร้าง ทดสอบ' },
        attachmentCount: 0,
      },
    ]);
  });

  it('describes a task that has only a title and a day', async () => {
    await addTask({ startDate: '2027-05-05', isAllStaff: true });

    const { tasks } = await scheduleFor(await addStaff(), '2027-05');
    expect(tasks).toMatchObject([
      {
        endDate: '2027-05-05',
        startTime: null,
        endTime: null,
        location: '',
        description: '',
        isAllStaff: true,
        assignees: [],
        creator: null,
      },
    ]);
  });

  it.each(['', '?month=', '?month=2027-13', '?month=2027-1', '?month=2027-01-01'])(
    'is refused for an address that names no month: "%s"',
    async (query) => {
      const response = await get(`/api/tasks${query}`, await signInAs(await addStaff()));
      expect(response.status).toBe(400);
      expect(await errorCodeOf(response)).toBe('VALIDATION_ERROR');
    },
  );
});

describe('who sees a task', () => {
  it('shows a draft to its creator and to a schedule manager alone', async () => {
    const [creator, assignee] = [await addStaff(), await addStaff()];
    const day = { startDate: '2027-06-10', createdBy: creator, assignees: [assignee] };
    await addTask({ ...day, title: 'ร่าง', status: 'draft' });
    await addTask({ ...day, title: 'ยืนยันแล้ว', status: 'confirmed' });
    await addTask({ ...day, title: 'ยกเลิก', status: 'cancelled' });
    // Nobody created an Imported Task, and nobody is not the one who asks.
    await addTask({ startDate: '2027-06-10', title: 'ร่างที่นำเข้า', status: 'draft' });

    const everyone = ['ยืนยันแล้ว', 'ยกเลิก'];
    expect(await titlesFor(creator, '2027-06')).toEqual(['ร่าง', ...everyone]);
    expect(await titlesFor(await addStaff({ roles: ['schedule_manager'] }), '2027-06')).toEqual([
      'ร่าง',
      ...everyone,
      'ร่างที่นำเข้า',
    ]);
    for (const other of [assignee, await addStaff(), await addStaff({ roles: ['admin'] })]) {
      expect(await titlesFor(other, '2027-06')).toEqual(everyone);
    }
  });
});

describe('one task', () => {
  it('is open to every Staff once confirmed, and still when cancelled', async () => {
    const day = { startDate: '2027-06-20', createdBy: await addStaff() };
    const reader = await addStaff();
    for (const status of ['confirmed', 'cancelled'] as const) {
      const id = await addTask({ ...day, status });
      expect(await taskFor(reader, id)).toMatchObject({ id, status });
    }
  });

  it('has no creator when it is an Imported Task', async () => {
    const id = await addTask({ startDate: '2027-06-20' });
    expect(await taskFor(await addStaff(), id)).toMatchObject({ creator: null });
  });

  it('answers for a draft of someone else as if it did not exist', async () => {
    const [creator, assignee] = [await addStaff(), await addStaff()];
    const draft = { startDate: '2027-06-20', status: 'draft' as const };
    const id = await addTask({ ...draft, createdBy: creator, assignees: [assignee] });
    const imported = await addTask(draft);

    for (const reader of [creator, await addStaff({ roles: ['schedule_manager'] })]) {
      expect(await taskFor(reader, id)).toMatchObject({ id, status: 'draft' });
    }
    expect((await open(creator, imported)).status).toBe(404);
    for (const other of [assignee, await addStaff(), await addStaff({ roles: ['admin'] })]) {
      const [hidden, missing] = [await open(other, id), await open(other, 999_999)];
      expect([hidden.status, missing.status]).toEqual([404, 404]);
      const answer = await hidden.text();
      expect(answer).toBe(await missing.text());
      expect(answer).toContain('TASK_NOT_FOUND');
    }
  });

  it('marks the assignees who no longer work here', async () => {
    const [left, here] = [await addStaff({ status: 'inactive' }), await addStaff()];
    const id = await addTask({ startDate: '2027-06-20', assignees: [left, here] });
    expect((await taskFor(here, id)).assignees).toEqual([
      { id: left, name: 'นายสมมติ ทดสอบ', isActive: false },
      { id: here, name: 'นายสมมติ ทดสอบ', isActive: true },
    ]);
  });

  it('tells its creator and a schedule manager what they may do with it, and nobody else', async () => {
    const [creator, assignee] = [await addStaff(), await addStaff()];
    const manager = await addStaff({ roles: ['schedule_manager'] });
    const task = { startDate: '2027-06-20', createdBy: creator, assignees: [assignee] };

    for (const [status, ofCreator, ofManager] of [
      ['draft', ['edit', 'confirm', 'delete', 'attach'], ['edit', 'confirm', 'delete', 'attach']],
      // Once confirmed, only a schedule manager can delete it.
      ['confirmed', ['edit', 'cancel', 'attach'], ['edit', 'cancel', 'delete', 'attach']],
      ['cancelled', ['restore'], ['restore', 'delete']],
    ] as const) {
      const id = await addTask({ ...task, status });
      expect((await taskFor(creator, id)).actions).toEqual(ofCreator);
      expect((await taskFor(manager, id)).actions).toEqual(ofManager);
    }
    const id = await addTask(task);
    for (const other of [assignee, await addStaff(), await addStaff({ roles: ['admin'] })]) {
      expect((await taskFor(other, id)).actions).toEqual([]);
    }
  });

  it.each(['x', '0', '1.5'])('is refused for an address that names none: %s', async (id) => {
    const response = await open(await addStaff(), id);
    expect(response.status).toBe(400);
    expect(await errorCodeOf(response)).toBe('VALIDATION_ERROR');
  });
});

describe('the locations to suggest', () => {
  async function locations() {
    const response = await get('/api/tasks/locations', await signInAs(await addStaff()));
    expect(response.status).toBe(200);
    const body: unknown = await response.json();
    const answer = locationListResponseSchema.parse(body);
    expect(body).toEqual(answer);
    return answer.locations;
  }

  it('are those of confirmed tasks alone, the most used first and never more than 200', async () => {
    const at = (location: string, status?: 'draft' | 'cancelled') =>
      addTask({ startDate: '2025-01-06', location, status });
    await at('ใช้ครั้งเดียว');
    for (const location of ['ใช้บ่อย', 'ใช้สองครั้ง', 'ใช้บ่อย', 'ใช้สองครั้ง', 'ใช้บ่อย', '']) {
      await at(location);
    }
    for (const status of ['draft', 'cancelled'] as const) {
      await at(`ของงาน ${status}`, status);
      await at('ใช้สองครั้ง', status);
      await at('ใช้สองครั้ง', status);
    }

    const suggested = await locations();
    expect(suggested.slice(0, 2)).toEqual(['ใช้บ่อย', 'ใช้สองครั้ง']);
    expect(suggested).toContain('ใช้ครั้งเดียว');
    expect(suggested.filter((location) => location === '' || /^ของงาน/.test(location))).toEqual([]);

    await env.DB.prepare(
      `WITH RECURSIVE numbers(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM numbers WHERE n < 250)
       INSERT INTO tasks (title, start_date, end_date, status, location)
       SELECT 'งาน', '2025-01-07', '2025-01-07', 'confirmed', 'แห่งที่ ' || n FROM numbers`,
    ).run();
    const cut = await locations();
    expect(cut).toHaveLength(200);
    expect(cut.slice(0, 2)).toEqual(['ใช้บ่อย', 'ใช้สองครั้ง']);
  });
});

describe('a month with more tasks than it can show', () => {
  it('holds the first 500 and says that it is cut, counting only what the person may see', async () => {
    const [creator, other] = [await addStaff(), await addStaff()];
    // One at a time would take most of the time of this file.
    await env.DB.prepare(
      `WITH RECURSIVE numbers(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM numbers WHERE n < 500)
       INSERT INTO tasks (title, start_date, end_date, status)
       SELECT 'งานที่ ' || n, '2027-07-02', '2027-07-02', 'confirmed' FROM numbers`,
    ).run();
    await addTask({ title: 'ร่าง', startDate: '2027-07-01', status: 'draft', createdBy: creator });

    const whole = await scheduleFor(other, '2027-07');
    expect(whole.tasks).toHaveLength(500);
    expect(whole.isCut).toBe(false);

    const cut = await scheduleFor(creator, '2027-07');
    expect(cut.tasks).toHaveLength(500);
    expect(cut.tasks[0]?.title).toBe('ร่าง');
    expect(cut.isCut).toBe(true);
  });
});

const add = async (staffId: number, task: object) =>
  sendJson('POST', '/api/tasks', task, { cookie: await signInAs(staffId) });

/** Adds a task as this Staff does, and returns its id. */
async function added(staffId: number, task: object) {
  const response = await add(staffId, task);
  expect(response.status).toBe(201);
  const body: unknown = await response.json();
  const answer = newTaskResponseSchema.parse(body);
  expect(body).toEqual(answer);
  return answer.id;
}

const open = async (staffId: number, id: number | string) =>
  get(`/api/tasks/${id}`, await signInAs(staffId));

/** One task as this Staff gets it. */
async function taskFor(staffId: number, id: number) {
  const response = await open(staffId, id);
  expect(response.status).toBe(200);
  const body: unknown = await response.json();
  const answer = taskResponseSchema.parse(body);
  expect(body).toEqual(answer);
  return answer.task;
}

describe('adding a task', () => {
  it('needs only a title, a day and a status, and makes whoever adds it the creator', async () => {
    const me = await addStaff({ firstName: 'ผู้เพิ่ม' });
    const started = Date.now();
    const id = await added(me, {
      title: '  ประชุมทีม ',
      startDate: '2027-08-02',
      status: 'confirmed',
    });

    const { updatedAt, ...task } = await taskFor(await addStaff(), id);
    expect(task).toEqual({
      id,
      title: 'ประชุมทีม',
      startDate: '2027-08-02',
      endDate: '2027-08-02',
      startTime: null,
      endTime: null,
      location: '',
      description: '',
      status: 'confirmed',
      isAllStaff: false,
      assignees: [],
      creator: { id: me, name: 'นายผู้เพิ่ม ทดสอบ' },
      attachments: [],
      removedAttachments: [],
      actions: [],
    });
    expect(Math.abs(Date.parse(updatedAt) - started)).toBeLessThan(60_000);
  });

  it('keeps every field, with its people in the order given, and records it once', async () => {
    const [me, first, second] = [await addStaff(), await addStaff(), await addStaff()];
    const values = {
      title: 'ลงพื้นที่',
      startDate: '2027-08-10',
      endDate: '2027-08-12',
      startTime: '08:30',
      endTime: '16:00',
      location: 'หมู่บ้านตัวอย่าง',
      description: 'เตรียมอุปกรณ์\nออกเดินทางพร้อมกัน',
      status: 'draft',
      isAllStaff: false,
      assigneeIds: [second, me, first],
    };
    const id = await added(me, values);

    const { assigneeIds, ...shown } = values;
    const task = await taskFor(me, id);
    expect(task).toMatchObject(shown);
    expect(task.assignees.map((person) => person.id)).toEqual(assigneeIds);
    expect(await historyOf('task', id)).toEqual([
      { actor: me, action: 'task.create', before: null, after: values },
    ]);
  });

  it('for everyone names nobody', async () => {
    const me = await addStaff();
    const task = { title: 'ประชุมใหญ่', startDate: '2027-08-03', status: 'confirmed' };
    const id = await added(me, { ...task, isAllStaff: true });
    expect(await taskFor(me, id)).toMatchObject({ isAllStaff: true, assignees: [] });

    const both = await add(me, { ...task, isAllStaff: true, assigneeIds: [me] });
    expect(both.status).toBe(400);
    expect(await errorCodeOf(both)).toBe('VALIDATION_ERROR');
  });

  it('takes only people who work here, and otherwise writes nothing', async () => {
    const me = await addStaff();
    const before = await historyLength();
    for (const other of [await addStaff({ status: 'inactive' }), 999_999]) {
      const response = await add(me, {
        title: 'มอบหมายไม่ได้',
        startDate: '2027-09-01',
        status: 'confirmed',
        assigneeIds: [me, other],
      });
      expect(response.status).toBe(409);
      expect(await errorCodeOf(response)).toBe('ASSIGNEE_UNAVAILABLE');
    }
    expect(await titlesFor(me, '2027-09')).toEqual([]);
    expect(await historyLength()).toBe(before);
  });

  it('adds nothing when its history cannot be written', async () => {
    const me = await addStaff();
    const response = await withoutHistory(() =>
      add(me, { title: 'ไม่มีประวัติ', startDate: '2027-10-01', status: 'confirmed' }),
    );
    expect(response.status).toBe(500);
    expect(await titlesFor(me, '2027-10')).toEqual([]);
  });
});

describe('what a new task is refused for', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const NEW = { title: 'งานใหม่', startDate: '2027-11-10', status: 'confirmed' };

  /** The fields that the API finds fault with, or none when it takes the task. */
  async function faultsOf(values: object) {
    const response = await add(await addStaff(), { ...NEW, ...values });
    if (response.status === 201) {
      return [];
    }
    expect(response.status).toBe(400);
    const { error } = (await response.json()) as {
      error: { code: string; details: { path: string }[] };
    };
    expect(error.code).toBe('VALIDATION_ERROR');
    return error.details.map(({ path }) => path);
  }

  it.each([
    ['no title', { title: ' ' }, 'title'],
    ['no first day', { startDate: undefined }, 'startDate'],
    ['a day that does not exist', { startDate: '2027-02-29' }, 'startDate'],
    ['no status', { status: undefined }, 'status'],
    ['a status that no new task has', { status: 'cancelled' }, 'status'],
    ['a last day before the first', { endDate: '2027-11-09' }, 'endDate'],
    ['32 days', { endDate: '2027-12-11' }, 'endDate'],
    ['an end without a start', { endTime: '10:00' }, 'startTime'],
    ['an end at the start', { startTime: '10:00', endTime: '10:00' }, 'endTime'],
    ['an end before the start', { startTime: '22:00', endTime: '01:00' }, 'endTime'],
    ['a time that does not exist', { startTime: '24:00' }, 'startTime'],
    ['301 characters of title', { title: 'ก'.repeat(301) }, 'title'],
    ['201 characters of location', { location: 'ก'.repeat(201) }, 'location'],
    ['5,001 characters of description', { description: 'ก'.repeat(5001) }, 'description'],
    ['the same assignee twice', { assigneeIds: [1, 1] }, 'assigneeIds'],
  ])('%s', async (_what, values, field) => {
    expect(await faultsOf(values)).toEqual([field]);
  });

  it('is not length up to the limit, 31 days, or a day long past', async () => {
    const longest = {
      title: 'ก'.repeat(300),
      location: 'ก'.repeat(200),
      description: 'ก'.repeat(5000),
      startDate: '2019-01-01',
      endDate: '2019-01-31',
    };
    expect(await faultsOf(longest)).toEqual([]);
  });

  it.each([
    // Still the 15th in UTC, and already the 16th in Thailand.
    ['2026-12-15T17:30:00.000Z', '2028-12-16', '2028-12-17'],
    ['2028-02-29T03:00:00.000Z', '2030-02-28', '2030-03-01'],
  ])('is a first day over 2 years ahead in Thailand, at %s', async (now, last, tooFar) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) });
    expect(await faultsOf({ startDate: last })).toEqual([]);
    expect(await faultsOf({ startDate: tooFar })).toEqual(['startDate']);
  });

  it('is never known outside, because adding a task sends nothing to LINE', async () => {
    const send = vi.spyOn(globalThis, 'fetch');
    await added(await addStaff(), NEW);
    expect(send).not.toHaveBeenCalled();
  });
});

const edit = async (staffId: number, id: number, values: object, bindings?: Cloudflare.Env) =>
  sendJson('PUT', `/api/tasks/${id}`, values, { cookie: await signInAs(staffId), bindings });

/** The task that a change answers with. */
async function changedTask(response: Response) {
  expect(response.status).toBe(200);
  const body: unknown = await response.json();
  const answer = taskResponseSchema.parse(body);
  expect(body).toEqual(answer);
  return answer.task;
}

async function expectRefusal(response: Response, status: number, code: string) {
  expect({ status: response.status, code: await errorCodeOf(response) }).toEqual({ status, code });
}

/** What the form sends for this task when nothing in it was touched, with the version it was opened at. */
async function formOf(staffId: number, id: number) {
  const { title, startDate, endDate, startTime, endTime, location, description, ...task } =
    await taskFor(staffId, id);
  return {
    ...{ title, startDate, endDate, startTime, endTime, location, description },
    status: task.status,
    isAllStaff: task.isAllStaff,
    assigneeIds: task.assignees.map((person) => person.id),
    updatedAt: task.updatedAt,
  };
}

/** A creator, an Assignee of theirs, someone else, an admin and a Schedule Manager. */
async function everyKindOfStaff() {
  return {
    creator: await addStaff(),
    assignee: await addStaff(),
    other: await addStaff(),
    admin: await addStaff({ roles: ['admin'] }),
    manager: await addStaff({ roles: ['schedule_manager'] }),
  };
}

describe('editing a task', () => {
  it.each(['draft', 'confirmed'] as const)(
    'replaces every field of a %s one, long past or not, and records it once',
    async (status) => {
      const [creator, first, second] = [await addStaff(), await addStaff(), await addStaff()];
      const id = await addTask({
        title: 'เดิม',
        startDate: '2020-02-03',
        startTime: '09:00',
        status,
        createdBy: creator,
        assignees: [first, creator],
      });
      const { updatedAt, ...before } = await formOf(creator, id);
      const after = {
        title: 'ใหม่',
        startDate: '2020-02-04',
        endDate: '2020-02-05',
        startTime: '10:00',
        endTime: '11:30',
        location: 'ศาลาตัวอย่าง',
        description: 'รายละเอียดใหม่',
        status,
        isAllStaff: false,
        assigneeIds: [creator, second, first],
      };

      const task = await changedTask(await edit(creator, id, { ...after, updatedAt }));
      expect(task).toEqual(await taskFor(creator, id));
      const { updatedAt: newVersion, ...saved } = await formOf(creator, id);
      expect(saved).toEqual(after);
      expect(newVersion > updatedAt).toBe(true);
      expect(await historyOf('task', id)).toEqual([
        { actor: creator, action: 'task.update', before, after },
      ]);
    },
  );

  it('takes people out, all of them when it becomes a task for everyone', async () => {
    const [creator, first, second] = [await addStaff(), await addStaff(), await addStaff()];
    const id = await addTask({
      startDate: '2028-01-03',
      createdBy: creator,
      assignees: [first, second],
    });
    const people = async (values: object) => {
      const form = { ...(await formOf(creator, id)), ...values };
      return (await changedTask(await edit(creator, id, form))).assignees.map((each) => each.id);
    };
    expect(await people({ assigneeIds: [second] })).toEqual([second]);
    expect(await people({ assigneeIds: [first, second] })).toEqual([first, second]);
    expect(await people({ assigneeIds: [], isAllStaff: true })).toEqual([]);
  });

  it('is for its creator and a schedule manager alone, and never changes the creator', async () => {
    const { creator, assignee, other, admin, manager } = await everyKindOfStaff();
    const id = await addTask({
      startDate: '2028-01-04',
      createdBy: creator,
      assignees: [assignee],
    });

    for (const person of [assignee, other, admin]) {
      const form = { ...(await formOf(person, id)), title: 'แก้โดยคนอื่น' };
      await expectRefusal(await edit(person, id, form), 403, 'FORBIDDEN');
    }
    expect(await historyOf('task', id)).toEqual([]);
    for (const person of [creator, manager]) {
      const form = { ...(await formOf(person, id)), title: `แก้โดย ${person}` };
      expect(await changedTask(await edit(person, id, form))).toMatchObject({
        title: `แก้โดย ${person}`,
        creator: { id: creator },
      });
    }
  });

  it('is for a schedule manager alone when nobody who works here created it', async () => {
    const { creator, other, admin, manager } = await everyKindOfStaff();
    const session = await signInAs(creator);
    const imported = await addTask({ startDate: '2028-01-05' });
    const left = await addTask({ startDate: '2028-01-05', createdBy: creator });
    const form = await formOf(creator, left);
    await env.DB.prepare("UPDATE staff SET status = 'inactive' WHERE id = ?1").bind(creator).run();

    const byCreator = await sendJson('PUT', `/api/tasks/${left}`, form, { cookie: session });
    await expectRefusal(byCreator, 401, 'UNAUTHENTICATED');
    for (const id of [imported, left]) {
      for (const person of [other, admin]) {
        await expectRefusal(await edit(person, id, await formOf(person, id)), 403, 'FORBIDDEN');
      }
      const changed = { ...(await formOf(manager, id)), title: 'แก้แล้ว' };
      const task = await changedTask(await edit(manager, id, changed));
      expect(task.creator?.id).toBe(id === imported ? undefined : creator);
    }
  });

  it('answers for a draft as if it did not exist, but to its creator and a schedule manager', async () => {
    const { creator, assignee, other, admin, manager } = await everyKindOfStaff();
    const id = await addTask({
      startDate: '2028-01-06',
      status: 'draft',
      createdBy: creator,
      assignees: [assignee],
    });
    const form = await formOf(creator, id);
    for (const person of [assignee, other, admin]) {
      const [hidden, missing] = [await edit(person, id, form), await edit(person, 999_999, form)];
      expect([hidden.status, missing.status]).toEqual([404, 404]);
      expect(await hidden.text()).toBe(await missing.text());
    }
    expect(await changedTask(await edit(manager, id, { ...form, title: 'แก้ร่าง' }))).toMatchObject({
      title: 'แก้ร่าง',
      status: 'draft',
      creator: { id: creator },
    });
  });

  it('can confirm a draft with the same save, and never turns a confirmed one back', async () => {
    const creator = await addStaff();
    const id = await addTask({ startDate: '2028-01-07', status: 'draft', createdBy: creator });
    const confirmed = { ...(await formOf(creator, id)), title: 'ยืนยันเลย', status: 'confirmed' };
    expect(await changedTask(await edit(creator, id, confirmed))).toMatchObject({
      title: 'ยืนยันเลย',
      status: 'confirmed',
    });
    expect((await historyOf('task', id)).map(({ action }) => action)).toEqual(['task.confirm']);

    const back = { ...(await formOf(creator, id)), status: 'draft' };
    await expectRefusal(await edit(creator, id, back), 409, 'STATUS_CHANGE_NOT_ALLOWED');
    const cancelled = { ...back, status: 'cancelled' };
    await expectRefusal(await edit(creator, id, cancelled), 400, 'VALIDATION_ERROR');
    expect(await taskFor(creator, id)).toMatchObject({ status: 'confirmed' });
  });

  it('is refused to everyone while the task is cancelled', async () => {
    const { creator, manager } = await everyKindOfStaff();
    const id = await addTask({ startDate: '2028-01-08', status: 'cancelled', createdBy: creator });
    for (const person of [creator, manager]) {
      const form = { ...(await formOf(person, id)), title: 'แก้งานยกเลิก' };
      for (const status of ['confirmed', 'draft']) {
        await expectRefusal(await edit(person, id, { ...form, status }), 409, 'TASK_CANCELLED');
      }
    }
    expect(await taskFor(creator, id)).toMatchObject({ title: 'งานทดสอบ', status: 'cancelled' });
    expect(await historyOf('task', id)).toEqual([]);
  });

  it('is refused when someone else changed the task first, and writes nothing', async () => {
    const { creator, manager } = await everyKindOfStaff();
    const id = await addTask({ startDate: '2028-01-09', createdBy: creator, assignees: [creator] });
    const opened = await formOf(creator, id);
    const late = { ...opened, title: 'มาทีหลัง', assigneeIds: [manager] };
    const first = async (title: string) =>
      changedTask(await edit(manager, id, { ...(await formOf(manager, id)), title }));

    await first('มาก่อน');
    await expectRefusal(await edit(creator, id, late), 409, 'CHANGED_MEANWHILE');

    // Between what the request reads and what it writes.
    const current = { ...late, updatedAt: (await taskFor(creator, id)).updatedAt };
    const bindings = envWithOverlap(async () => {
      await first('มาก่อนนิดเดียว');
    });
    await expectRefusal(await edit(creator, id, current, bindings), 409, 'CHANGED_MEANWHILE');

    expect(await taskFor(creator, id)).toMatchObject({
      title: 'มาก่อนนิดเดียว',
      assignees: [{ id: creator }],
    });
    expect((await historyOf('task', id)).map(({ actor }) => actor)).toEqual([manager, manager]);
  });

  it('gives two changes different versions, even within the same moment', async () => {
    const creator = await addStaff();
    const id = await addTask({ startDate: '2028-01-10', createdBy: creator });
    // As if the clock of the database stood still or went back.
    const ahead = '2999-12-31T23:59:59.500Z';
    await env.DB.prepare('UPDATE tasks SET updated_at = ?1 WHERE id = ?2').bind(ahead, id).run();
    const form = { ...(await formOf(creator, id)), title: 'ใหม่' };
    const { updatedAt } = await changedTask(await edit(creator, id, form));
    expect(updatedAt).toBe('2999-12-31T23:59:59.501Z');
  });

  it('writes nothing when nothing is different, or when its history cannot be written', async () => {
    const creator = await addStaff();
    const id = await addTask({ startDate: '2028-01-11', createdBy: creator, assignees: [creator] });
    const form = await formOf(creator, id);
    expect((await changedTask(await edit(creator, id, form))).updatedAt).toBe(form.updatedAt);

    const failed = await withoutHistory(() =>
      edit(creator, id, { ...form, title: 'ไม่มีประวัติ', assigneeIds: [] }),
    );
    expect(failed.status).toBe(500);
    expect(await formOf(creator, id)).toEqual(form);
    expect(await historyOf('task', id)).toEqual([]);
  });

  it('keeps an assignee who has left, and takes them out but never in again', async () => {
    const [creator, left, here] = [await addStaff(), await addStaff(), await addStaff()];
    const id = await addTask({
      startDate: '2028-01-12',
      createdBy: creator,
      assignees: [left, here],
    });
    await env.DB.prepare("UPDATE staff SET status = 'inactive' WHERE id = ?1").bind(left).run();
    const save = async (assigneeIds: number[]) =>
      edit(creator, id, { ...(await formOf(creator, id)), assigneeIds });

    expect((await changedTask(await save([here, left]))).assignees).toMatchObject([
      { id: here, isActive: true },
      { id: left, isActive: false },
    ]);
    expect((await changedTask(await save([here]))).assignees).toMatchObject([{ id: here }]);
    await expectRefusal(await save([here, left]), 409, 'ASSIGNEE_UNAVAILABLE');
    expect((await taskFor(creator, id)).assignees).toMatchObject([{ id: here }]);
  });

  it('follows the rules of a new task, and needs every field', async () => {
    const creator = await addStaff();
    const id = await addTask({ startDate: '2028-01-13', createdBy: creator });
    const form = await formOf(creator, id);
    const wrong: [object, string][] = [
      [{ title: ' ' }, 'title'],
      [{ location: undefined }, 'location'],
      [{ updatedAt: undefined }, 'updatedAt'],
      [{ endDate: '2028-01-12' }, 'endDate'],
      [{ endDate: '2028-02-13' }, 'endDate'],
      [{ startDate: '2199-01-01', endDate: '2199-01-01' }, 'startDate'],
      [{ endTime: '10:00' }, 'startTime'],
      [{ startTime: '10:00', endTime: '10:00' }, 'endTime'],
      [{ isAllStaff: true, assigneeIds: [creator] }, 'assigneeIds'],
    ];
    for (const [values, field] of wrong) {
      const response = await edit(creator, id, { ...form, ...values });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: 'VALIDATION_ERROR', details: [{ path: field }] },
      });
    }
    expect(await formOf(creator, id)).toEqual(form);
  });

  it('limits the days only when they change, so a long Imported Task can still be edited', async () => {
    const manager = await addStaff({ roles: ['schedule_manager'] });
    const id = await addTask({ startDate: '2028-01-01', endDate: '2028-03-31' });
    const form = { ...(await formOf(manager, id)), title: 'งานยาวที่นำเข้า' };
    expect(await changedTask(await edit(manager, id, form))).toMatchObject({ title: form.title });

    const moved = { ...(await formOf(manager, id)), endDate: '2028-03-30' };
    await expectRefusal(await edit(manager, id, moved), 400, 'VALIDATION_ERROR');
  });
});

const changeStatus = async (
  staffId: number,
  id: number,
  change: { status: string; updatedAt: string },
  bindings?: Cloudflare.Env,
) =>
  sendJson('PUT', `/api/tasks/${id}/status`, change, { cookie: await signInAs(staffId), bindings });

/** Asks for this status with the version that the person sees now. */
const moveTo = async (staffId: number, id: number, status: string) =>
  changeStatus(staffId, id, { status, updatedAt: (await taskFor(staffId, id)).updatedAt });

const STATUSES = ['draft', 'confirmed', 'cancelled'] as const;

describe('changing the status of a task', () => {
  it.each([
    ['draft', 'confirmed', 'task.confirm'],
    ['confirmed', 'cancelled', 'task.cancel'],
    ['cancelled', 'confirmed', 'task.restore'],
  ] as const)('goes from %s to %s, and records it once', async (from, to, action) => {
    const [creator, first, second] = [await addStaff(), await addStaff(), await addStaff()];
    const id = await addTask({
      title: 'เปลี่ยนสถานะ',
      startDate: '2028-05-01',
      location: 'ศาลาตัวอย่าง',
      status: from,
      createdBy: creator,
      assignees: [second, first],
    });
    const { updatedAt, ...before } = await formOf(creator, id);

    const task = await changedTask(await moveTo(creator, id, to));
    expect(task).toEqual(await taskFor(creator, id));
    expect(task.updatedAt > updatedAt).toBe(true);
    const after = { ...before, status: to };
    expect(await formOf(creator, id)).toEqual({ ...after, updatedAt: task.updatedAt });
    expect(await historyOf('task', id)).toEqual([{ actor: creator, action, before, after }]);
  });

  it('goes no other way', async () => {
    const manager = await addStaff({ roles: ['schedule_manager'] });
    const allowed = ['draft to confirmed', 'confirmed to cancelled', 'cancelled to confirmed'];
    for (const from of STATUSES) {
      const id = await addTask({ startDate: '2028-05-02', status: from, createdBy: manager });
      for (const to of STATUSES.filter((status) => !allowed.includes(`${from} to ${status}`))) {
        await expectRefusal(await moveTo(manager, id, to), 409, 'STATUS_CHANGE_NOT_ALLOWED');
      }
      expect(await taskFor(manager, id)).toMatchObject({ status: from });
      expect(await historyOf('task', id)).toEqual([]);
    }
    const id = await addTask({ startDate: '2028-05-02' });
    await expectRefusal(await moveTo(manager, id, 'deleted'), 400, 'VALIDATION_ERROR');
  });

  it('is for its creator and a schedule manager alone', async () => {
    const { creator, assignee, other, admin, manager } = await everyKindOfStaff();
    const task = { startDate: '2028-05-03', createdBy: creator, assignees: [assignee] };
    for (const [status, to] of [
      ['confirmed', 'cancelled'],
      ['cancelled', 'confirmed'],
    ] as const) {
      const id = await addTask({ ...task, status });
      for (const person of [assignee, other, admin]) {
        await expectRefusal(await moveTo(person, id, to), 403, 'FORBIDDEN');
      }
      expect(await historyOf('task', id)).toEqual([]);
      expect(await changedTask(await moveTo(manager, id, to))).toMatchObject({
        status: to,
        creator: { id: creator },
      });
    }

    const draft = await addTask({ ...task, status: 'draft' });
    const change = { status: 'confirmed', updatedAt: (await taskFor(creator, draft)).updatedAt };
    for (const person of [assignee, other, admin]) {
      const hidden = await changeStatus(person, draft, change);
      const missing = await changeStatus(person, 999_999, change);
      expect([hidden.status, missing.status]).toEqual([404, 404]);
      expect(await hidden.text()).toBe(await missing.text());
    }
    expect((await changeStatus(manager, draft, change)).status).toBe(200);
  });

  it('is for a schedule manager alone when nobody who works here created it', async () => {
    const { creator, other, admin, manager } = await everyKindOfStaff();
    const session = await signInAs(creator);
    const imported = await addTask({ startDate: '2028-05-04' });
    const left = await addTask({ startDate: '2028-05-04', createdBy: creator });
    const { updatedAt } = await taskFor(creator, left);
    await env.DB.prepare("UPDATE staff SET status = 'inactive' WHERE id = ?1").bind(creator).run();

    const change = { status: 'cancelled', updatedAt };
    const byCreator = await sendJson('PUT', `/api/tasks/${left}/status`, change, {
      cookie: session,
    });
    await expectRefusal(byCreator, 401, 'UNAUTHENTICATED');
    for (const id of [imported, left]) {
      for (const status of ['cancelled', 'confirmed']) {
        for (const person of [other, admin]) {
          await expectRefusal(await moveTo(person, id, status), 403, 'FORBIDDEN');
        }
        expect(await changedTask(await moveTo(manager, id, status))).toMatchObject({ status });
      }
    }
  });

  it('is refused when someone else changed the task first, and writes nothing', async () => {
    const { creator, manager } = await everyKindOfStaff();
    const id = await addTask({ startDate: '2028-05-05', createdBy: creator });
    const seen = await formOf(creator, id);
    const cancel = { status: 'cancelled', updatedAt: seen.updatedAt };
    await changedTask(await edit(manager, id, { ...seen, title: 'มาก่อน' }));
    await expectRefusal(await changeStatus(creator, id, cancel), 409, 'CHANGED_MEANWHILE');

    const { updatedAt } = await taskFor(creator, id);
    const bindings = envWithOverlap(async () => {
      expect((await moveTo(manager, id, 'cancelled')).status).toBe(200);
    });
    const late = await changeStatus(creator, id, { ...cancel, updatedAt }, bindings);
    await expectRefusal(late, 409, 'CHANGED_MEANWHILE');
    expect((await historyOf('task', id)).map(({ actor }) => actor)).toEqual([manager, manager]);
  });
});

const remove = async (
  staffId: number,
  id: number,
  { updatedAt }: { updatedAt: string },
  bindings?: Cloudflare.Env,
) =>
  sendJson('DELETE', `/api/tasks/${id}?${new URLSearchParams({ updatedAt })}`, undefined, {
    cookie: await signInAs(staffId),
    bindings,
  });

async function expectDeleted(response: Response, staffId: number, id: number) {
  expect(response.status).toBe(204);
  expect(await response.text()).toBe('');
  await expectRefusal(await open(staffId, id), 404, 'TASK_NOT_FOUND');
}

describe('deleting a task', () => {
  it('takes it out for good, and keeps a whole copy of it in the history', async () => {
    const [creator, first, second] = [await addStaff(), await addStaff(), await addStaff()];
    const task = {
      title: 'ลบทิ้ง',
      startDate: '2028-06-01',
      endDate: '2028-06-02',
      startTime: '08:30',
      endTime: '16:00',
      location: 'ศาลาตัวอย่าง',
      description: 'รายละเอียด',
      status: 'draft' as const,
    };
    const id = await addTask({ ...task, createdBy: creator, assignees: [second, first] });
    const kept = await addTask({
      title: 'ยังอยู่',
      startDate: '2028-06-01',
      createdBy: creator,
      assignees: [first],
    });

    await expectDeleted(await remove(creator, id, await taskFor(creator, id)), creator, id);
    expect(await titlesFor(creator, '2028-06')).toEqual(['ยังอยู่']);
    expect((await taskFor(creator, kept)).assignees).toMatchObject([{ id: first }]);
    const assigned = env.DB.prepare(
      'SELECT count(*) AS total FROM task_assignees WHERE task_id = ?1',
    );
    expect(await assigned.bind(id).first('total')).toBe(0);
    expect(await historyOf('task', id)).toEqual([
      {
        actor: creator,
        action: 'task.delete',
        before: {
          ...task,
          isAllStaff: false,
          assigneeIds: [second, first],
          creatorId: creator,
          fileNames: [],
        },
        after: null,
      },
    ]);
  });

  it('is for its creator while it is a draft, and for a schedule manager always', async () => {
    const { creator, assignee, other, admin, manager } = await everyKindOfStaff();
    const task = { startDate: '2028-06-10', createdBy: creator, assignees: [assignee] };
    for (const status of ['confirmed', 'cancelled'] as const) {
      const id = await addTask({ ...task, status });
      const seen = await taskFor(creator, id);
      for (const person of [creator, assignee, other, admin]) {
        await expectRefusal(await remove(person, id, seen), 403, 'FORBIDDEN');
      }
      expect(await taskFor(creator, id)).toEqual(seen);
      expect(await historyOf('task', id)).toEqual([]);
      await expectDeleted(await remove(manager, id, seen), manager, id);
    }

    const draft = await addTask({ ...task, status: 'draft' });
    const seen = await taskFor(creator, draft);
    for (const person of [assignee, other, admin]) {
      const [hidden, missing] = [
        await remove(person, draft, seen),
        await remove(person, 999_999, seen),
      ];
      expect([hidden.status, missing.status]).toEqual([404, 404]);
      expect(await hidden.text()).toBe(await missing.text());
    }
    await expectDeleted(await remove(manager, draft, seen), manager, draft);
  });

  it('is for a schedule manager alone when it is an Imported Task', async () => {
    const { other, admin, manager } = await everyKindOfStaff();
    const id = await addTask({ startDate: '2028-06-11' });
    const seen = await taskFor(manager, id);
    for (const person of [other, admin]) {
      await expectRefusal(await remove(person, id, seen), 403, 'FORBIDDEN');
    }
    await expectDeleted(await remove(manager, id, seen), manager, id);
    expect(await historyOf('task', id)).toMatchObject([{ before: { creatorId: null } }]);
  });

  it('is refused when someone else changed or deleted the task first, and writes nothing', async () => {
    const { creator, manager } = await everyKindOfStaff();
    const id = await addTask({
      startDate: '2028-06-12',
      status: 'draft',
      createdBy: creator,
      assignees: [creator],
    });
    const seen = await formOf(creator, id);
    await changedTask(await edit(manager, id, { ...seen, title: 'มาก่อน' }));
    await expectRefusal(await remove(creator, id, seen), 409, 'CHANGED_MEANWHILE');

    // Between what the request reads and what it writes.
    const current = await taskFor(creator, id);
    const confirmed = envWithOverlap(async () => {
      expect((await moveTo(manager, id, 'confirmed')).status).toBe(200);
    });
    await expectRefusal(await remove(creator, id, current, confirmed), 409, 'CHANGED_MEANWHILE');
    expect(await taskFor(creator, id)).toMatchObject({
      title: 'มาก่อน',
      status: 'confirmed',
      assignees: [{ id: creator }],
    });

    const latest = await taskFor(manager, id);
    const deleted = envWithOverlap(async () => {
      expect((await remove(manager, id, latest)).status).toBe(204);
    });
    await expectRefusal(await remove(manager, id, latest, deleted), 409, 'CHANGED_MEANWHILE');
    await expectRefusal(await remove(manager, id, latest), 404, 'TASK_NOT_FOUND');
    expect((await historyOf('task', id)).map(({ action }) => action)).toEqual([
      'task.update',
      'task.confirm',
      'task.delete',
    ]);
  });

  it('never gives its number to another task, whose history would then be mixed with its own', async () => {
    const creator = await addStaff();
    const draft = { title: 'ร่าง', startDate: '2028-06-15', status: 'draft' };
    const numbers: number[] = [];
    for (let count = 0; count < 3; count += 1) {
      const id = await added(creator, { ...draft, assigneeIds: [creator] });
      expect((await taskFor(creator, id)).assignees).toMatchObject([{ id: creator }]);
      await expectDeleted(await remove(creator, id, await taskFor(creator, id)), creator, id);
      numbers.push(id);
    }
    expect(new Set(numbers).size).toBe(3);
    for (const id of numbers) {
      expect((await historyOf('task', id)).map(({ action }) => action)).toEqual([
        'task.create',
        'task.delete',
      ]);
    }
  });

  it('needs the version that the person saw', async () => {
    const creator = await addStaff();
    const id = await addTask({ startDate: '2028-06-13', status: 'draft', createdBy: creator });
    const response = await sendJson('DELETE', `/api/tasks/${id}`, undefined, {
      cookie: await signInAs(creator),
    });
    await expectRefusal(response, 400, 'VALIDATION_ERROR');
  });

  it('deletes nothing when its history cannot be written', async () => {
    const creator = await addStaff();
    const id = await addTask({
      startDate: '2028-06-14',
      status: 'draft',
      createdBy: creator,
      assignees: [creator],
    });
    const seen = await taskFor(creator, id);
    const failed = await withoutHistory(() => remove(creator, id, seen));
    expect(failed.status).toBe(500);
    expect(await taskFor(creator, id)).toEqual(seen);
  });
});

describe('the Role Grant of a schedule manager', () => {
  it('counts from the next request on, both when it is given and when it is taken away', async () => {
    const [admin, person] = [await addStaff({ roles: ['admin'] }), await addStaff()];
    const [asAdmin, asPerson] = [await signInAs(admin), await signInAs(person)];
    const id = await addTask({ startDate: '2028-05-06', createdBy: await addStaff() });
    const grant = `/api/staff/${person}/roles/schedule_manager`;
    const rename = async (title: string) => {
      const form = { ...(await formOf(admin, id)), title };
      return (await sendJson('PUT', `/api/tasks/${id}`, form, { cookie: asPerson })).status;
    };

    expect(await rename('ก่อนได้สิทธิ์')).toBe(403);
    expect((await sendJson('PUT', grant, undefined, { cookie: asAdmin })).status).toBe(200);
    expect(await rename('มีสิทธิ์')).toBe(200);
    expect((await sendJson('DELETE', grant, undefined, { cookie: asAdmin })).status).toBe(200);
    expect(await rename('ถูกถอนสิทธิ์')).toBe(403);
    expect(await taskFor(person, id)).toMatchObject({ title: 'มีสิทธิ์', actions: [] });
  });
});

it('sends nothing to LINE when a task changes', async () => {
  const creator = await addStaff();
  const id = await addTask({ startDate: '2028-05-07', status: 'draft', createdBy: creator });
  const send = vi.spyOn(globalThis, 'fetch');
  await changedTask(await edit(creator, id, { ...(await formOf(creator, id)), title: 'ใหม่' }));
  for (const status of ['confirmed', 'cancelled', 'confirmed']) {
    await changedTask(await moveTo(creator, id, status));
  }
  const manager = await addStaff({ roles: ['schedule_manager'] });
  await expectDeleted(await remove(manager, id, await taskFor(manager, id)), manager, id);
  expect(send).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});
