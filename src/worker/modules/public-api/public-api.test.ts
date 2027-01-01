import { publicTasksResponseSchema } from '@shared/schemas/public-api';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../app';
import { addAttachment } from '../../test/attachments';
import { APP_ORIGIN, expectRefusal, get, sendJson, signInAs } from '../../test/client';
import { envWithFailingDatabase } from '../../test/failing-database';
import { fakeLine, lineEnv } from '../../test/line';
import { addStaff } from '../../test/staff';
import { addTask } from '../../test/tasks';

afterEach(() => {
  vi.restoreAllMocks();
});

let lastCaller = 0;

/** Asks as another website does. Each call comes from an address of its own, so the limit stays out of the way. */
function ask(
  query: string,
  {
    cookie,
    address,
    bindings = env,
  }: { cookie?: string; address?: string; bindings?: Cloudflare.Env } = {},
) {
  lastCaller += 1;
  return app.request(
    `/api/public/v1/tasks${query}`,
    {
      headers: {
        origin: 'https://website.example',
        'cf-connecting-ip': address ?? `2001:db8::${lastCaller.toString(16)}`,
        ...(cookie && { cookie }),
      },
    },
    bindings,
  );
}

/** What the Public API answers for these months. */
async function tasksIn(from: string, to = from) {
  const response = await ask(`?from=${from}&to=${to}`);
  expect(response.status).toBe(200);
  return publicTasksResponseSchema.parse(await response.json());
}

const titlesIn = async (from: string, to?: string) =>
  (await tasksIn(from, to)).tasks.map(({ title }) => title);

describe('what the Public API tells of a task', () => {
  it('is its title, days, hours and location, whoever asks', async () => {
    const [creator, assignee] = [await addStaff(), await addStaff({ birthDate: '1990-04-05' })];
    const taskId = await addTask({
      title: 'ประชุมประจำเดือน',
      startDate: '2027-04-05',
      endDate: '2027-04-06',
      startTime: '09:00',
      endTime: '12:00',
      location: 'ห้องประชุมชั้น 2',
      description: 'เรื่องภายใน',
      createdBy: creator,
      assignees: [assignee],
    });
    await addAttachment({ taskId, uploadedBy: creator });

    const response = await ask('?from=2027-04&to=2027-04');
    expect(response.status).toBe(200);
    // Not through the schema, which would leave out a field that should not be there.
    const body = await response.json();
    expect(body).toEqual({
      tasks: [
        {
          id: expect.stringMatching(/^[0-9a-f]{32}$/),
          title: 'ประชุมประจำเดือน',
          startDate: '2027-04-05',
          endDate: '2027-04-06',
          startTime: '09:00',
          endTime: '12:00',
          location: 'ห้องประชุมชั้น 2',
        },
      ],
      isCut: false,
    });

    const signedIn = await ask('?from=2027-04&to=2027-04', { cookie: await signInAs(creator) });
    // The same answer again, so the id has not changed either.
    expect(await signedIn.json()).toEqual(body);
  });

  it('is null for hours and a location that the task does not have', async () => {
    await addTask({ title: 'ทั้งวัน', startDate: '2027-05-01' });
    await addTask({ title: 'มีแค่เวลาเริ่ม', startDate: '2027-05-02', startTime: '08:30' });

    const { tasks } = await tasksIn('2027-05');
    expect(
      tasks.map(({ title, startTime, endTime, location }) => [title, startTime, endTime, location]),
    ).toEqual([
      ['ทั้งวัน', null, null, null],
      ['มีแค่เวลาเริ่ม', '08:30', null, null],
    ]);
  });
});

it('shows a task from the moment it is confirmed, except while it is cancelled', async () => {
  const creator = await addStaff();
  const cookie = await signInAs(creator);
  const id = await addTask({
    title: 'ตรวจเยี่ยม',
    startDate: '2027-06-10',
    status: 'draft',
    createdBy: creator,
  });
  const change = async (status: string) => {
    const { task } = (await (await get(`/api/tasks/${id}`, cookie)).json()) as {
      task: { updatedAt: string };
    };
    const response = await sendJson(
      'PUT',
      `/api/tasks/${id}/status`,
      { status, updatedAt: task.updatedAt },
      { cookie },
    );
    expect(response.ok).toBe(true);
  };

  expect(await titlesIn('2027-06')).toEqual([]);
  await change('confirmed');
  expect(await titlesIn('2027-06')).toEqual(['ตรวจเยี่ยม']);
  await change('cancelled');
  expect(await titlesIn('2027-06')).toEqual([]);
  await change('confirmed');
  expect(await titlesIn('2027-06')).toEqual(['ตรวจเยี่ยม']);
});

it('puts the tasks in order of their first day, then their hours, the whole day last', async () => {
  await addTask({ title: 'วันที่ 2 ทั้งวัน', startDate: '2027-08-02' });
  await addTask({ title: 'วันที่ 2 บ่าย', startDate: '2027-08-02', startTime: '13:00' });
  await addTask({ title: 'วันที่ 2 เช้า ก', startDate: '2027-08-02', startTime: '09:00' });
  await addTask({ title: 'วันที่ 2 เช้า ข', startDate: '2027-08-02', startTime: '09:00' });
  await addTask({ title: 'วันที่ 1', startDate: '2027-08-01', endDate: '2027-08-31' });

  expect(await titlesIn('2027-08')).toEqual([
    'วันที่ 1',
    'วันที่ 2 เช้า ก',
    'วันที่ 2 เช้า ข',
    'วันที่ 2 บ่าย',
    'วันที่ 2 ทั้งวัน',
  ]);
});

describe('the months asked for', () => {
  it('hold every task with a day in them once, with its real first and last day', async () => {
    await addTask({ title: 'จบก่อนช่วง', startDate: '2026-01-20', endDate: '2026-01-31' });
    await addTask({ title: 'คลุมทั้งช่วง', startDate: '2026-01-15', endDate: '2026-05-15' });
    await addTask({ title: 'คร่อมต้นช่วง', startDate: '2026-01-31', endDate: '2026-02-01' });
    await addTask({ title: 'ข้ามเดือนในช่วง', startDate: '2026-02-28', endDate: '2026-03-01' });
    await addTask({ title: 'ต้นเดือนมีนาคม', startDate: '2026-03-01' });
    await addTask({ title: 'คร่อมท้ายช่วง', startDate: '2026-04-30', endDate: '2026-05-01' });
    await addTask({ title: 'เริ่มหลังช่วง', startDate: '2026-05-01' });

    const { tasks } = await tasksIn('2026-02', '2026-04');
    expect(tasks.map(({ title, startDate, endDate }) => [title, startDate, endDate])).toEqual([
      ['คลุมทั้งช่วง', '2026-01-15', '2026-05-15'],
      ['คร่อมต้นช่วง', '2026-01-31', '2026-02-01'],
      ['ข้ามเดือนในช่วง', '2026-02-28', '2026-03-01'],
      ['ต้นเดือนมีนาคม', '2026-03-01', '2026-03-01'],
      ['คร่อมท้ายช่วง', '2026-04-30', '2026-05-01'],
    ]);
    // A month of 28 days. What starts on the day after it must not come along.
    expect(await titlesIn('2026-02')).toEqual(['คลุมทั้งช่วง', 'คร่อมต้นช่วง', 'ข้ามเดือนในช่วง']);
  });

  it('hold at most 2,000 tasks, and the answer says when there are more', async () => {
    // One at a time would take most of the time of this file.
    await env.DB.prepare(
      `WITH RECURSIVE numbers(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM numbers WHERE n < 2000)
       INSERT INTO tasks (title, start_date, end_date, status)
       SELECT 'งานที่ ' || n, '2025-07-02', '2025-07-02', 'confirmed' FROM numbers`,
    ).run();
    await addTask({ title: 'ร่าง', startDate: '2025-07-01', status: 'draft' });

    const whole = await tasksIn('2025-07');
    expect(whole.tasks).toHaveLength(2000);
    expect(whole.isCut).toBe(false);

    await addTask({ title: 'งานแรก', startDate: '2025-07-01' });
    const cut = await tasksIn('2025-07');
    expect(cut.tasks).toHaveLength(2000);
    expect(cut.tasks[0]?.title).toBe('งานแรก');
    expect(cut.isCut).toBe(true);
  });

  it('may be 12 at most, across the end of a year too', async () => {
    expect((await ask('?from=2027-03&to=2028-02')).status).toBe(200);
    await expectRefusal(await ask('?from=2027-03&to=2028-03'), 400, 'VALIDATION_ERROR');
  });

  it.each([
    ['nothing is given', ''],
    ['the last month is missing', '?from=2027-01'],
    ['the first month is missing', '?to=2027-01'],
    ['a day is given', '?from=2027-01-01&to=2027-01-31'],
    ['there is no such month', '?from=2027-01&to=2027-13'],
    ['a month is given twice', '?from=2027-01&from=2027-02&to=2027-03'],
    ['the last month is before the first', '?from=2027-02&to=2027-01'],
    ['the last month is in a year before the first', '?from=2027-01&to=2026-12'],
    ['there are 13 months', '?from=2027-01&to=2028-01'],
  ])('are refused without a look at the database when %s', async (_, query) => {
    const bindings = envWithFailingDatabase(new Error('The database was asked'));
    await expectRefusal(await ask(query, { bindings }), 400, 'VALIDATION_ERROR');
  });
});

describe('limit on requests to the Public API', () => {
  // The limiter counts by the minute on the clock, so a run that crosses into the next one starts over.
  it(
    'lets one IP address ask 60 times a minute, and leaves the others and sign-in alone',
    { retry: 2 },
    async () => {
      lastCaller += 1;
      const address = `192.0.2.${lastCaller}`;
      const query = '?from=2024-01&to=2024-01';

      // One that is refused counts too.
      expect((await ask('', { address })).status).toBe(400);
      for (let request = 2; request <= 60; request += 1) {
        expect((await ask(query, { address })).status, `request ${request}`).toBe(200);
      }
      await expectRefusal(await ask(query, { address }), 429, 'RATE_LIMITED');

      expect((await ask(query)).status).toBe(200);

      fakeLine({ token: { userId: 'U-same-network' } });
      const signIn = await app.request(
        '/api/auth/line/sign-in',
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: APP_ORIGIN,
            'cf-connecting-ip': address,
          },
          body: JSON.stringify({ idToken: 'token' }),
        },
        lineEnv,
      );
      expect(signIn.status).toBe(200);
    },
  );
});

describe('a page of another website', () => {
  const path = '/api/public/v1/tasks?from=2024-01&to=2024-01';
  const limited = { ...env, PUBLIC_API_LIMITER: { limit: async () => ({ success: false }) } };

  it.each([
    [200, '?from=2024-01&to=2024-01', undefined],
    [400, '?from=2024-01', undefined],
    [429, '?from=2024-01&to=2024-01', limited],
    [500, '?from=2024-01&to=2024-01', envWithFailingDatabase(new Error('The database is down'))],
  ])('can read an answer of status %i, which nobody keeps', async (status, query, bindings) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { status: answered, headers } = await ask(query, { bindings });
    expect(answered).toBe(status);
    expect(headers.get('access-control-allow-origin')).toBe('*');
    // Without it no browser hands over an answer to a request with cookies.
    expect(headers.get('access-control-allow-credentials')).toBeNull();
    expect(headers.get('cache-control')).toBe('no-store');
    expect(headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('is told before it asks that it may only read', async () => {
    const response = await app.request(
      path,
      {
        method: 'OPTIONS',
        headers: {
          origin: 'https://website.example',
          'access-control-request-method': 'POST',
        },
      },
      env,
    );
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(response.headers.get('access-control-allow-methods')).toBe('GET');
  });

  it('cannot read any other route', async () => {
    const cookie = await signInAs(await addStaff());
    for (const other of ['/api/health', '/api/tasks?month=2024-01', '/api/auth/session']) {
      const response = await app.request(
        other,
        { headers: { origin: 'https://website.example', cookie } },
        env,
      );
      expect(response.status, other).toBe(200);
      expect(response.headers.get('access-control-allow-origin'), other).toBeNull();
    }
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('cannot change anything with %s', async (method) => {
    const send = (origin: string) => app.request(path, { method, headers: { origin } }, env);
    await expectRefusal(await send('https://website.example'), 403, 'FOREIGN_ORIGIN');
    // Neither can the app's own page.
    await expectRefusal(await send(APP_ORIGIN), 404, 'NOT_FOUND');
  });
});
