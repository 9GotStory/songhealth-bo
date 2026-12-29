import { monthScheduleResponseSchema } from '@shared/schemas/tasks';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { errorCodeOf, get, signInAs } from '../../test/client';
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
