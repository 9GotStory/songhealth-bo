import { changeListResponseSchema } from '@shared/schemas/audit';
import { lineSignInResponseSchema } from '@shared/schemas/auth';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setAdmin } from '../../../scripts/set-admin-steps';
import { historyLength, historyOf, withoutHistory } from './audit';
import { get, sendJson, sessionCookieFrom } from './client';
import { addLineBinding, fakeLine, lineEnv } from './line';
import { addStaff } from './staff';

afterEach(() => {
  vi.restoreAllMocks();
});

/** Runs the command on the local D1. Each answer is one line that the System Owner types. */
const run = (...answers: string[]) => runWithOverlap(async () => {}, ...answers);

/** Completes `other` after the System Owner agreed and before the command writes. */
async function runWithOverlap(other: () => Promise<unknown>, ...answers: string[]) {
  const screen: string[] = [];
  const isDone = await setAdmin({
    batch: async (statements) => {
      if (answers.length === 0) {
        await other();
      }
      const results = await env.DB.batch<Record<string, unknown>>(
        statements.map(({ sql, params = [] }) => env.DB.prepare(sql).bind(...params)),
      );
      return results.map((result) => result.results);
    },
    ask: async (question) => {
      screen.push(question);
      const answer = answers.shift();
      if (answer === undefined) {
        throw new Error(`Nobody answers: ${question}`);
      }
      return answer;
    },
    say: (line) => screen.push(line),
  });
  expect(answers).toEqual([]);
  return { isDone, screen: screen.join('\n') };
}

/** Sends a Binding Request as the owner of a LINE account does. */
async function requestBinding(lineUserId: string, staffCode: string, displayName: string) {
  fakeLine({ token: { userId: lineUserId, displayName } });
  const response = await sendJson(
    'POST',
    '/api/auth/line/binding-requests',
    { idToken: 'token', staffCode, requestId: crypto.randomUUID() },
    { bindings: lineEnv },
  );
  expect(response.status).toBe(200);
}

async function signInWithLine(lineUserId: string) {
  fakeLine({ token: { userId: lineUserId } });
  const response = await sendJson(
    'POST',
    '/api/auth/line/sign-in',
    { idToken: 'token' },
    { bindings: lineEnv },
  );
  return {
    answer: lineSignInResponseSchema.parse(await response.json()),
    cookie: sessionCookieFrom(response),
  };
}

// First, while the database of this file is still empty.
it('gives an empty database an admin who can sign in and read what the System Owner did', async () => {
  expect(await env.DB.prepare('SELECT count(*) AS n FROM staff').first('n')).toBe(0);
  await requestBinding('U-owner', 'own-01', 'เจ้าของ');

  const { isDone, screen } = await run(
    ' OWN-01 ',
    'y',
    '1',
    'สมมติ',
    'เริ่มระบบ',
    'นักวิชาการสาธารณสุข',
    'ข้าราชการ',
    'y',
  );

  expect(isDone).toBe(true);
  expect(screen).toContain('เจ้าของ');
  const { answer, cookie } = await signInWithLine('U-owner');
  expect(answer).toMatchObject({
    outcome: 'signed-in',
    staff: {
      name: 'นายสมมติ เริ่มระบบ',
      department: null,
      position: 'นักวิชาการสาธารณสุข',
      assignedPositions: [],
      roles: ['admin'],
    },
  });

  const { changes } = changeListResponseSchema.parse(
    await (await get('/api/audit', cookie)).json(),
  );
  const staffId = answer.outcome === 'signed-in' ? answer.staff.id : 0;
  const owner = { kind: 'owner', staffId: null };
  const binding = { displayName: 'เจ้าของ', enteredCode: 'own-01' };
  expect(changes).toMatchObject([
    {
      actor: owner,
      action: 'role_grant.create',
      entityId: staffId,
      before: null,
      after: { role: 'admin' },
    },
    {
      actor: owner,
      action: 'line_binding.approve',
      before: { ...binding, staffId: null, status: 'pending' },
      after: { ...binding, staffId, status: 'approved' },
    },
    {
      actor: owner,
      action: 'staff.create',
      entityId: staffId,
      before: null,
      after: {
        code: 'OWN-01',
        prefix: 'นาย',
        firstName: 'สมมติ',
        lastName: 'เริ่มระบบ',
        departmentId: null,
        position: 'นักวิชาการสาธารณสุข',
        assignedPositions: [],
        employmentTypeId: 1,
        birthDate: null,
        status: 'active',
      },
    },
    {
      actor: owner,
      action: 'employment_type.create',
      entityId: 1,
      before: null,
      after: { name: 'ข้าราชการ', isActive: true },
    },
  ]);
});

/** Everything that the command can change, except for the history, which `historyLength` covers. */
async function snapshot() {
  const [staff, grants, bindings, types] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM staff ORDER BY id'),
    env.DB.prepare('SELECT * FROM role_grants ORDER BY staff_id, role'),
    env.DB.prepare('SELECT * FROM line_bindings ORDER BY id'),
    env.DB.prepare('SELECT * FROM employment_types ORDER BY id'),
  ]);
  return {
    history: await historyLength(),
    tables: [staff, grants, bindings, types].map((table) => table?.results),
  };
}

const rolesOf = async (staffId: number) => {
  const { results } = await env.DB.prepare('SELECT role FROM role_grants WHERE staff_id = ?1')
    .bind(staffId)
    .all<{ role: string }>();
  return results.map(({ role }) => role);
};

describe('someone who is in the system already', () => {
  it('becomes an admin, is not added again, and can sign in with the account that waits', async () => {
    const staffId = await addStaff({ code: 'OLD-01', roles: ['schedule_manager'] });
    const people = (await snapshot()).tables[0];
    await requestBinding('U-old', 'OLD-01', 'บัญชีที่รอ');

    const { isDone, screen } = await run('old-01', 'y');

    expect(isDone).toBe(true);
    expect(screen).toContain('บัญชีที่รอ');
    expect((await snapshot()).tables[0]).toEqual(people);
    const { answer } = await signInWithLine('U-old');
    expect(answer).toMatchObject({
      outcome: 'signed-in',
      staff: { id: staffId, roles: ['admin', 'schedule_manager'] },
    });
    expect(await historyOf('staff', staffId)).toEqual([]);
    expect(await historyOf('role_grant', staffId)).toEqual([
      { actor: null, action: 'role_grant.create', before: null, after: { role: 'admin' } },
    ]);
  });

  it('becomes an admin before they ask for a LINE Binding, and is told to ask', async () => {
    const staffId = await addStaff({ code: 'OLD-02' });

    const { isDone, screen } = await run('OLD-02', 'y');

    expect(isDone).toBe(true);
    expect(await rolesOf(staffId)).toEqual(['admin']);
    expect(screen).toContain('ยังเข้าใช้ไม่ได้');
  });

  it('stays as they are when the command runs again', async () => {
    await addStaff({ code: 'OLD-03' });
    await requestBinding('U-again', 'OLD-03', 'รันซ้ำ');
    await run('OLD-03', 'y');
    const before = await snapshot();

    const { isDone, screen } = await run('OLD-03');

    expect(isDone).toBe(true);
    expect(screen).toContain('ไม่มีอะไรต้องทำ');
    expect(await snapshot()).toEqual(before);
  });

  it('is refused while they no longer work here, because they could not sign in', async () => {
    await addStaff({ code: 'OLD-04', status: 'inactive' });
    await addLineBinding({ lineUserId: 'U-left', status: 'pending', enteredCode: 'OLD-04' });
    const before = await snapshot();

    const { isDone, screen } = await run('OLD-04');

    expect(isDone).toBe(false);
    expect(screen).toContain('ไม่ปฏิบัติงานแล้ว');
    expect(await snapshot()).toEqual(before);
  });
});

const statusOf = (bindingId: number) =>
  env.DB.prepare('SELECT status FROM line_bindings WHERE id = ?1').bind(bindingId).first('status');

/** Adds someone and one Binding Request for each name, in this order. */
async function addWithRequests(code: string, ...displayNames: string[]) {
  const staffId = await addStaff({ code });
  const requests: number[] = [];
  for (const [index, displayName] of displayNames.entries()) {
    requests.push(
      await addLineBinding({
        lineUserId: `U-${code}-${index}`,
        staffId,
        status: 'pending',
        enteredCode: code,
        displayName,
        requestedAt: `2027-01-0${index + 1}T00:00:00.000Z`,
      }),
    );
  }
  return { staffId, requests };
}

describe('several requests for one code', () => {
  it('are shown with their names in LINE, and only the one that is picked is approved', async () => {
    const { requests } = await addWithRequests('MANY-1', 'คนแปลกหน้า', 'ตัวจริง');

    // Neither 0 nor 3 is in the list.
    const { isDone, screen } = await run('MANY-1', '0', '3', '2', 'y');

    expect(isDone).toBe(true);
    expect(screen).toMatch(/1\. "คนแปลกหน้า".*\n2\. "ตัวจริง"/);
    expect(await Promise.all(requests.map(statusOf))).toEqual(['pending', 'approved']);
    expect((await signInWithLine('U-MANY-1-1')).answer.outcome).toBe('signed-in');
  });

  it('all go on waiting when none is picked, and the person is an admin still', async () => {
    const { staffId, requests } = await addWithRequests('MANY-2', 'หนึ่ง', 'สอง');

    const { isDone, screen } = await run('MANY-2', '', 'y');

    expect(isDone).toBe(true);
    expect(screen).toContain('ยังเข้าใช้ไม่ได้');
    expect(await rolesOf(staffId)).toEqual(['admin']);
    expect(await Promise.all(requests.map(statusOf))).toEqual(['pending', 'pending']);
  });
});

it('leaves out a request that was sent for someone else who had the code before', async () => {
  const other = await addStaff({ code: 'NEW-CODE' });
  await addStaff({ code: 'REUSED' });
  const request = await addLineBinding({
    lineUserId: 'U-reused',
    staffId: other,
    status: 'pending',
    enteredCode: 'REUSED',
  });

  await run('REUSED', 'y');

  expect(await statusOf(request)).toBe('pending');
});

describe('someone who has a LINE Binding', () => {
  async function addBound(code: string) {
    const { staffId, requests } = await addWithRequests(code, 'บัญชีใหม่');
    const bound = await addLineBinding({
      lineUserId: `U-${code}-bound`,
      staffId,
      status: 'approved',
      enteredCode: code,
      displayName: 'บัญชีเดิม',
    });
    return { staffId, bound, request: requests[0] ?? 0 };
  }

  it('keeps it unless the System Owner picks the request', async () => {
    const { bound, request } = await addBound('BOUND-1');

    const { isDone, screen } = await run('BOUND-1', '', 'y');

    expect(isDone).toBe(true);
    expect(screen).toContain('บัญชีเดิม');
    expect(screen).not.toContain('ยังเข้าใช้ไม่ได้');
    expect([await statusOf(bound), await statusOf(request)]).toEqual(['approved', 'pending']);
  });

  it('gets the new account in its place, which ends the sessions of the old one', async () => {
    const { staffId, bound, request } = await addBound('BOUND-2');
    const { cookie } = await signInWithLine('U-BOUND-2-bound');

    const { isDone } = await run('BOUND-2', '1', 'y');

    expect(isDone).toBe(true);
    expect((await get('/api/auth/session', cookie)).status).toBe(401);
    expect((await signInWithLine('U-BOUND-2-0')).answer.outcome).toBe('signed-in');
    const old = { staffId, displayName: 'บัญชีเดิม', enteredCode: 'BOUND-2' };
    expect(await historyOf('line_binding', bound)).toEqual([
      {
        actor: null,
        action: 'line_binding.revoke',
        before: { ...old, status: 'approved' },
        after: { ...old, status: 'revoked' },
      },
    ]);
    expect(await historyOf('line_binding', request)).toMatchObject([
      { action: 'line_binding.approve', before: { staffId }, after: { staffId } },
    ]);
  });
});

describe('the questions about someone new', () => {
  it('come again until the answer can be saved, and use a list entry that exists', async () => {
    await env.DB.prepare(
      "INSERT INTO employment_types (name, is_active) VALUES ('ปิดแล้ว', 0), ('พนักงานราชการ', 1)",
    ).run();
    const types = (await snapshot()).tables[3];

    const { isDone, screen } = await run(
      '',
      'NEW-1',
      'y',
      '4',
      '2',
      ' ',
      'สมมติ',
      'ถามซ้ำ',
      'ก'.repeat(101),
      'นักวิชาการ',
      'ปิดแล้ว',
      ' พนักงานราชการ ',
      'y',
    );

    expect(isDone).toBe(true);
    expect(screen).toContain('นางสมมติ ถามซ้ำ');
    expect((await snapshot()).tables[3]).toEqual(types);
  });

  it('do not start when the code was a mistake', async () => {
    const before = await snapshot();
    expect((await run('TYPO', '')).isDone).toBe(false);
    expect(await snapshot()).toEqual(before);
  });
});

it('changes nothing when the System Owner does not agree', async () => {
  await addWithRequests('NO-1', 'ไม่ใช่ของฉัน');
  const before = await snapshot();
  expect((await run('NO-1', 'n')).isDone).toBe(false);
  expect(await snapshot()).toEqual(before);
});

it('saves nothing when the history cannot be written', async () => {
  await addWithRequests('NO-2', 'ชื่อ');
  const before = await snapshot();
  await withoutHistory(() => expect(run('NO-2', 'y')).rejects.toThrow('no history today'));
  expect(await snapshot()).toEqual(before);
});

describe('a change between the answer and the write', () => {
  const change = (sql: string, ...values: unknown[]) =>
    env.DB.prepare(sql)
      .bind(...values)
      .run();

  it('that withdraws the request leaves the person as they were, and the command says so', async () => {
    const { staffId, requests } = await addWithRequests('GONE-1', 'เปลี่ยนใจ');

    const { isDone, screen } = await runWithOverlap(
      () => change("UPDATE line_bindings SET status = 'withdrawn' WHERE id = ?1", requests[0]),
      'GONE-1',
      'y',
    );

    expect(isDone).toBe(false);
    expect(screen).toContain('รันคำสั่งนี้อีกครั้ง');
    expect(await rolesOf(staffId)).toEqual([]);
    expect(await historyOf('line_binding', requests[0] ?? 0)).toEqual([]);
  });

  it('that binds another account does not make its owner an admin', async () => {
    const { staffId } = await addWithRequests('GONE-2', 'ของเจ้าของระบบ');

    const { isDone } = await runWithOverlap(
      () => addLineBinding({ lineUserId: 'U-GONE-2-other', staffId, status: 'approved' }),
      'GONE-2',
      'y',
    );

    expect(isDone).toBe(false);
    expect(await rolesOf(staffId)).toEqual([]);
  });

  it('that adds someone else with the code gives them nothing', async () => {
    await env.DB.prepare("INSERT OR IGNORE INTO employment_types (name) VALUES ('ข้าราชการ')").run();
    const request = await addLineBinding({
      lineUserId: 'U-GONE-3',
      status: 'pending',
      enteredCode: 'GONE-3',
    });
    let other = 0;

    const { isDone } = await runWithOverlap(
      async () => {
        other = await addStaff({ code: 'GONE-3', firstName: 'คนอื่น' });
      },
      ...['GONE-3', 'y', '1', 'ตัวจริง', 'ทดสอบ', 'นักวิชาการ', 'ข้าราชการ', 'y'],
    );

    expect(isDone).toBe(false);
    expect(await rolesOf(other)).toEqual([]);
    expect(await statusOf(request)).toBe('pending');
  });

  it('that gives the code to someone else still goes to the person who was shown', async () => {
    const { staffId, requests } = await addWithRequests('GONE-4', 'ตัวจริง');
    let other = 0;

    const { isDone } = await runWithOverlap(
      async () => {
        await change("UPDATE staff SET staff_code = 'GONE-4-OLD' WHERE id = ?1", staffId);
        other = await addStaff({ code: 'GONE-4' });
      },
      'GONE-4',
      'y',
    );

    expect(isDone).toBe(true);
    expect([await rolesOf(staffId), await rolesOf(other)]).toEqual([['admin'], []]);
    expect(await statusOf(requests[0] ?? 0)).toBe('approved');
    expect((await signInWithLine('U-GONE-4-0')).answer).toMatchObject({ staff: { id: staffId } });
  });
});

it('shows a name in LINE without the characters that could change the screen', async () => {
  await addWithRequests('TRICK', '\u001b[2Jเจ้าของ\u202e\nadmin');
  const { screen } = await run('TRICK', 'n');
  expect(screen).toContain('[2Jเจ้าของadmin');
  expect(screen).not.toContain('\u001b');
  expect(screen).not.toContain('\u202e');
});
