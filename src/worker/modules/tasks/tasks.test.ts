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
