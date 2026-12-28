import {
  lineBindingListResponseSchema,
  lineBindingRecordResponseSchema,
  type LineBindingRecord,
} from '@shared/schemas/auth';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { historyLength, historyOf, withoutHistory } from '../../test/audit';
import { errorCodeOf, get, sendJson, sessionCookieFrom, signInAs } from '../../test/client';
import { addLineBinding, fakeLine, lineEnv } from '../../test/line';
import { envWithOverlap } from '../../test/overlap';
import { addStaff } from '../../test/staff';

let adminId = 0;
let admin = '';

beforeEach(async () => {
  // Each test starts with no request that waits and no account that is bound.
  await env.DB.prepare(
    `UPDATE line_bindings SET status = iif(status = 'pending', 'withdrawn', 'revoked')
      WHERE status IN ('pending', 'approved')`,
  ).run();
  adminId = await addStaff({ roles: ['admin'] });
  admin = await signInAs(adminId);
});

afterEach(() => {
  vi.restoreAllMocks();
});

type Options = Parameters<typeof sendJson>[3];

const send = (path: string, body: object, options: Options = {}) =>
  sendJson('POST', `/api/auth/line-bindings/${path}`, body, { cookie: admin, ...options });

/** `replaces` is the LINE Binding that the admin was told would be revoked. */
const approve = (
  id: number,
  staffId: number,
  { replaces = null, ...options }: Options & { replaces?: number | null } = {},
) => send(`${id}/approve`, { staffId, replaces, note: '' }, options);

const reject = (id: number, note = '', options?: Options) =>
  send(`${id}/reject`, { note }, options);

const revoke = (id: number, note = '', options?: Options) =>
  send(`${id}/revoke`, { note }, options);

async function saved(response: Response): Promise<LineBindingRecord> {
  expect(response.status).toBe(200);
  const text = await response.text();
  expect(text).not.toContain('U-');
  return lineBindingRecordResponseSchema.parse(JSON.parse(text)).binding;
}

async function expectRefusal(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(await errorCodeOf(response)).toBe(code);
}

/** Signs in as the owner of a LINE account does, and tells the outcome and the session cookie. */
async function signInWithLine(lineUserId: string) {
  fakeLine({ token: { userId: lineUserId } });
  const response = await sendJson(
    'POST',
    '/api/auth/line/sign-in',
    { idToken: 'token' },
    { bindings: lineEnv },
  );
  const answer = (await response.json()) as { outcome: string; note?: string };
  return { ...answer, cookie: sessionCookieFrom(response) };
}

const sessionStatus = async (cookie: string) => (await get('/api/auth/session', cookie)).status;

async function list(path: string) {
  const response = await get(`/api/auth/line-bindings${path}`, admin);
  expect(response.status).toBe(200);
  const text = await response.text();
  // Every account in these tests is called `U-` something.
  expect(text).not.toContain('U-');
  return lineBindingListResponseSchema.parse(JSON.parse(text)).bindings;
}

describe('the requests that wait', () => {
  it('are all told, with the name in LINE and the code as typed, never the LINE user ID', async () => {
    const staffId = await addStaff();
    const matched = await addLineBinding({
      lineUserId: 'U-matched',
      staffId,
      status: 'pending',
      displayName: 'ชื่อใน LINE',
      enteredCode: 'ex001',
      requestedAt: '2027-01-02T00:00:00.000Z',
    });
    const unmatched = await addLineBinding({
      lineUserId: 'U-unmatched',
      status: 'pending',
      enteredCode: 'WRONG',
      requestedAt: '2027-01-03T00:00:00.000Z',
    });
    for (const status of ['approved', 'rejected', 'revoked', 'withdrawn'] as const) {
      await addLineBinding({ lineUserId: `U-${status}`, staffId, status });
    }

    const undecided = { status: 'pending', reviewedAt: null, reviewedBy: null, note: '' };
    expect(await list('/pending')).toEqual([
      {
        id: matched,
        staffId,
        displayName: 'ชื่อใน LINE',
        enteredCode: 'ex001',
        requestedAt: '2027-01-02T00:00:00.000Z',
        ...undecided,
      },
      {
        id: unmatched,
        staffId: null,
        displayName: '',
        enteredCode: 'WRONG',
        requestedAt: '2027-01-03T00:00:00.000Z',
        ...undecided,
      },
    ]);
  });

  it('stand oldest first, and those for the same Staff next to each other', async () => {
    const [first, second] = [await addStaff(), await addStaff()];
    const ask = (lineUserId: string, staffId: number | null, day: number) =>
      addLineBinding({
        lineUserId,
        staffId,
        status: 'pending',
        requestedAt: `2027-01-0${day}T00:00:00.000Z`,
      });
    const owner = await ask('U-owner', first, 1);
    const unmatched = await ask('U-unmatched', null, 2);
    const other = await ask('U-other', second, 3);
    const another = await ask('U-another-unmatched', null, 4);
    const impostor = await ask('U-impostor', first, 5);

    expect((await list('/pending')).map(({ id }) => id)).toEqual([
      owner,
      impostor,
      unmatched,
      other,
      another,
    ]);
  });
});

describe('approving a request', () => {
  it('lets its owner sign in at once, and keeps who approved it, when and the note', async () => {
    const staffId = await addStaff();
    const id = await addLineBinding({ lineUserId: 'U-asks', staffId, status: 'pending' });
    expect((await signInWithLine('U-asks')).outcome).toBe('pending');

    const started = Date.now();
    const binding = await saved(
      await send(`${id}/approve`, { staffId, replaces: null, note: ' ตรวจบัตรแล้ว ' }),
    );
    expect(binding).toMatchObject({
      id,
      staffId,
      status: 'approved',
      reviewedBy: adminId,
      note: 'ตรวจบัตรแล้ว',
    });
    expect(Math.abs(Date.parse(binding.reviewedAt ?? '') - started)).toBeLessThan(60_000);

    const { outcome, cookie } = await signInWithLine('U-asks');
    expect(outcome).toBe('signed-in');
    expect(await (await get('/api/auth/session', cookie)).json()).toMatchObject({
      staff: { id: staffId },
    });
    expect(await list('/pending')).toEqual([]);
  });

  it('leaves one row of history, with the note', async () => {
    const staffId = await addStaff();
    const account = { displayName: 'ชื่อใน LINE', enteredCode: 'WRONG' };
    const id = await addLineBinding({ lineUserId: 'U-history', status: 'pending', ...account });
    const before = await historyLength();
    await saved(await send(`${id}/approve`, { staffId, replaces: null, note: 'พิมพ์รหัสผิด' }));

    expect(await historyOf('line_binding', id)).toEqual([
      {
        actor: adminId,
        action: 'line_binding.approve',
        before: { ...account, staffId: null, status: 'pending' },
        after: { ...account, staffId, status: 'approved' },
        note: 'พิมพ์รหัสผิด',
      },
    ]);
    expect(await historyLength()).toBe((before ?? 0) + 1);
  });

  it('needs an admin to choose the Staff when the code matches no one', async () => {
    const id = await addLineBinding({ lineUserId: 'U-mistyped', status: 'pending' });
    await expectRefusal(
      await send(`${id}/approve`, { replaces: null, note: '' }),
      400,
      'VALIDATION_ERROR',
    );
    expect((await list('/pending')).map((request) => request.id)).toEqual([id]);

    const staffId = await addStaff();
    expect(await saved(await approve(id, staffId))).toMatchObject({ staffId, status: 'approved' });
    expect((await signInWithLine('U-mistyped')).outcome).toBe('signed-in');
  });

  it('never gives a request that matches one Staff to another', async () => {
    const id = await addLineBinding({
      lineUserId: 'U-matches',
      staffId: await addStaff(),
      status: 'pending',
    });
    await expectRefusal(await approve(id, await addStaff()), 409, 'STAFF_MISMATCH');
    expect((await signInWithLine('U-matches')).outcome).toBe('pending');
  });

  it('is refused for someone who no longer works here, and for nobody', async () => {
    const left = await addStaff({ status: 'inactive' });
    const matched = await addLineBinding({ lineUserId: 'U-l', staffId: left, status: 'pending' });
    const unmatched = await addLineBinding({ lineUserId: 'U-n', status: 'pending' });
    await expectRefusal(await approve(matched, left), 409, 'STAFF_UNAVAILABLE');
    await expectRefusal(await approve(unmatched, left), 409, 'STAFF_UNAVAILABLE');
    await expectRefusal(await approve(unmatched, 999_999), 409, 'STAFF_UNAVAILABLE');
    expect(await list('/pending')).toHaveLength(2);
  });

  it('leaves the other requests for the same Staff waiting', async () => {
    const staffId = await addStaff();
    const owner = await addLineBinding({ lineUserId: 'U-owner', staffId, status: 'pending' });
    const other = await addLineBinding({ lineUserId: 'U-other', staffId, status: 'pending' });
    await saved(await approve(owner, staffId));
    expect((await list('/pending')).map(({ id }) => id)).toEqual([other]);
  });
});

describe('approving a request of someone who is bound already', () => {
  async function askFromNewAccount() {
    const staffId = await addStaff();
    const old = await addLineBinding({
      lineUserId: 'U-old',
      staffId,
      status: 'approved',
      displayName: 'บัญชีเดิม',
      note: 'อนุมัติครั้งแรก',
    });
    const id = await addLineBinding({ lineUserId: 'U-new', staffId, status: 'pending' });
    return { staffId, old, id };
  }

  it('revokes the old binding and ends its sessions', async () => {
    const { staffId, old, id } = await askFromNewAccount();
    const { cookie } = await signInWithLine('U-old');
    expect(await sessionStatus(cookie)).toBe(200);

    await saved(await approve(id, staffId, { replaces: old }));

    expect(await sessionStatus(cookie)).toBe(401);
    expect((await signInWithLine('U-old')).outcome).toBe('unbound');
    expect((await signInWithLine('U-new')).outcome).toBe('signed-in');
  });

  it('leaves one row of history for each of the two', async () => {
    const { staffId, old, id } = await askFromNewAccount();
    const before = await historyLength();
    await saved(await approve(id, staffId, { replaces: old }));

    const values = { staffId, displayName: 'บัญชีเดิม', enteredCode: 'TEST' };
    expect(await historyOf('line_binding', old)).toEqual([
      {
        actor: adminId,
        action: 'line_binding.revoke',
        before: { ...values, status: 'approved' },
        after: { ...values, status: 'revoked' },
      },
    ]);
    expect(await historyOf('line_binding', id)).toMatchObject([{ action: 'line_binding.approve' }]);
    expect(await historyLength()).toBe((before ?? 0) + 2);
  });

  it('revokes nothing when the request is taken back at that moment', async () => {
    const { staffId, old, id } = await askFromNewAccount();
    const before = await historyLength();
    const bindings = envWithOverlap(async () => {
      await env.DB.prepare("UPDATE line_bindings SET status = 'withdrawn' WHERE id = ?1")
        .bind(id)
        .run();
    });
    await expectRefusal(
      await approve(id, staffId, { replaces: old, bindings }),
      409,
      'LINE_BINDING_CHANGED',
    );
    expect((await signInWithLine('U-old')).outcome).toBe('signed-in');
    expect(await historyLength()).toBe(before);
  });

  it('gives way to another approval for the same Staff at that moment', async () => {
    const { staffId, old, id } = await askFromNewAccount();
    const rival = await addLineBinding({ lineUserId: 'U-rival', staffId, status: 'pending' });
    let isFirst = true;
    const bindings = envWithOverlap(async () => {
      if (isFirst) {
        isFirst = false;
        await saved(await approve(rival, staffId, { replaces: old }));
      }
    });
    await expectRefusal(
      await approve(id, staffId, { replaces: old, bindings }),
      409,
      'CHANGED_MEANWHILE',
    );
    expect((await signInWithLine('U-rival')).outcome).toBe('signed-in');
    expect((await signInWithLine('U-new')).outcome).toBe('pending');
  });

  it('is refused when the admin was told of no account, or of another one', async () => {
    const { staffId, old, id } = await askFromNewAccount();
    const before = await historyLength();
    await expectRefusal(await approve(id, staffId), 409, 'CHANGED_MEANWHILE');
    await expectRefusal(
      await approve(id, staffId, { replaces: old + 1 }),
      409,
      'CHANGED_MEANWHILE',
    );

    expect((await signInWithLine('U-old')).outcome).toBe('signed-in');
    expect((await signInWithLine('U-new')).outcome).toBe('pending');
    expect(await historyLength()).toBe(before);
  });
});

describe('rejecting a request', () => {
  it('tells its owner why, and leaves one row of history', async () => {
    const id = await addLineBinding({ lineUserId: 'U-rejected', status: 'pending' });
    const before = await historyLength();

    const binding = await saved(await reject(id, 'ไม่พบรหัสนี้'));
    expect(binding).toMatchObject({
      status: 'rejected',
      staffId: null,
      reviewedBy: adminId,
      note: 'ไม่พบรหัสนี้',
    });
    expect(binding.reviewedAt).not.toBeNull();
    expect(await signInWithLine('U-rejected')).toMatchObject({
      outcome: 'rejected',
      note: 'ไม่พบรหัสนี้',
    });
    expect(await list('/pending')).toEqual([]);

    const values = { staffId: null, displayName: '', enteredCode: 'TEST' };
    expect(await historyOf('line_binding', id)).toEqual([
      {
        actor: adminId,
        action: 'line_binding.reject',
        before: { ...values, status: 'pending' },
        after: { ...values, status: 'rejected' },
        note: 'ไม่พบรหัสนี้',
      },
    ]);
    expect(await historyLength()).toBe((before ?? 0) + 1);
  });

  it('leaves the LINE Binding that the Staff has', async () => {
    const staffId = await addStaff();
    await addLineBinding({ lineUserId: 'U-bound', staffId, status: 'approved' });
    const id = await addLineBinding({ lineUserId: 'U-impostor', staffId, status: 'pending' });
    await saved(await reject(id));
    expect((await signInWithLine('U-bound')).outcome).toBe('signed-in');
  });
});

describe('revoking a LINE Binding', () => {
  it('ends every session of the person from their next request, and leaves one row', async () => {
    const staffId = await addStaff();
    const id = await addLineBinding({ lineUserId: 'U-lost', staffId, status: 'approved' });
    const { cookie } = await signInWithLine('U-lost');
    expect(await sessionStatus(cookie)).toBe(200);
    const before = await historyLength();

    expect(await saved(await revoke(id, 'โทรศัพท์หาย'))).toMatchObject({
      status: 'revoked',
      staffId,
      reviewedBy: adminId,
      note: 'โทรศัพท์หาย',
    });
    expect(await sessionStatus(cookie)).toBe(401);
    expect((await signInWithLine('U-lost')).outcome).toBe('unbound');
    expect(await historyOf('line_binding', id)).toMatchObject([
      {
        action: 'line_binding.revoke',
        before: { status: 'approved' },
        after: { status: 'revoked' },
        note: 'โทรศัพท์หาย',
      },
    ]);
    expect(await historyLength()).toBe((before ?? 0) + 1);
  });

  it('is allowed for the last admin, whose LINE account may be in the wrong hands', async () => {
    await env.DB.prepare('DELETE FROM role_grants WHERE staff_id <> ?1').bind(adminId).run();
    const own = { lineUserId: 'U-admin', staffId: adminId, status: 'approved' } as const;
    await saved(await revoke(await addLineBinding(own)));
    expect(await sessionStatus(admin)).toBe(401);
  });
});

describe('a decision', () => {
  const statuses = ['approved', 'rejected', 'revoked', 'withdrawn'] as const;

  it.each(statuses)('about a request is refused when it is %s by now', async (status) => {
    const staffId = await addStaff();
    const id = await addLineBinding({ lineUserId: 'U-decided', staffId, status });
    const before = await historyLength();
    await expectRefusal(await approve(id, staffId), 409, 'LINE_BINDING_CHANGED');
    await expectRefusal(await reject(id), 409, 'LINE_BINDING_CHANGED');
    expect(await historyLength()).toBe(before);
  });

  it.each(['pending', 'rejected', 'revoked', 'withdrawn'] as const)(
    'to revoke is refused for one that is %s',
    async (status) => {
      const staffId = await addStaff();
      const id = await addLineBinding({ lineUserId: 'U-not-bound', staffId, status });
      await expectRefusal(await revoke(id), 409, 'LINE_BINDING_CHANGED');
    },
  );

  it.each([
    ['reject', 'pending', 'withdrawn'],
    ['revoke', 'approved', 'revoked'],
  ] as const)('to %s changes nothing that someone else changed first', async (what, from, to) => {
    const id = await addLineBinding({
      lineUserId: 'U-raced',
      staffId: await addStaff(),
      status: from,
    });
    const before = await historyLength();
    const bindings = envWithOverlap(async () => {
      await env.DB.prepare('UPDATE line_bindings SET status = ?2 WHERE id = ?1').bind(id, to).run();
    });
    const attempt = { reject, revoke }[what];
    await expectRefusal(await attempt(id, 'มาช้า', { bindings }), 409, 'LINE_BINDING_CHANGED');
    expect(await historyLength()).toBe(before);
  });

  it('is not saved when its history cannot be written', async () => {
    const staffId = await addStaff();
    const bound = await addLineBinding({ lineUserId: 'U-kept', staffId, status: 'approved' });
    const waits = await addLineBinding({ lineUserId: 'U-waits', staffId, status: 'pending' });
    for (const attempt of [
      () => approve(waits, staffId, { replaces: bound }),
      () => reject(waits),
      () => revoke(bound),
    ]) {
      expect((await withoutHistory(attempt)).status).toBe(500);
    }
    expect((await signInWithLine('U-kept')).outcome).toBe('signed-in');
    expect((await signInWithLine('U-waits')).outcome).toBe('pending');
  });

  it('about nothing, or with too long a note, is refused', async () => {
    const id = await addLineBinding({ lineUserId: 'U-note', status: 'pending' });
    for (const attempt of [approve(999_999, adminId), reject(999_999), revoke(999_999)]) {
      await expectRefusal(await attempt, 404, 'LINE_BINDING_NOT_FOUND');
    }
    await expectRefusal(await reject(id, 'ก'.repeat(501)), 400, 'VALIDATION_ERROR');
    expect(await saved(await reject(id, 'ก'.repeat(500)))).toMatchObject({ status: 'rejected' });
  });
});

describe('the requests of one Staff', () => {
  it('are all told, whatever became of them, newest first', async () => {
    const staffId = await addStaff();
    const statuses = ['revoked', 'withdrawn', 'rejected', 'approved', 'pending'] as const;
    for (const [index, status] of statuses.entries()) {
      const requestedAt = `2027-02-0${index + 1}T00:00:00.000Z`;
      await addLineBinding({ lineUserId: `U-of-${status}`, staffId, status, requestedAt });
    }
    await addLineBinding({ lineUserId: 'U-of-another', staffId: adminId, status: 'pending' });

    const told = await list(`/staff/${staffId}`);
    expect(told.map(({ status }) => status)).toEqual(statuses.toReversed());
    expect(told.every((binding) => binding.staffId === staffId)).toBe(true);
  });

  it('hold what was approved for them although the code matched no one', async () => {
    const staffId = await addStaff();
    const id = await addLineBinding({ lineUserId: 'U-chosen', status: 'pending' });
    await saved(await approve(id, staffId));
    expect(await list(`/staff/${staffId}`)).toMatchObject([{ id, reviewedBy: adminId }]);
  });

  it('are none for someone who never asked', async () => {
    expect(await list(`/staff/${await addStaff()}`)).toEqual([]);
  });
});

it.each([
  ['someone without a Role Grant', []],
  ['a schedule manager', ['schedule_manager']],
])('is closed to %s', async (_who, roles) => {
  const self = await addStaff({ roles });
  const cookie = await signInAs(self);
  const own = await addLineBinding({ lineUserId: 'U-self', staffId: self, status: 'pending' });

  // What does not exist is refused for the same reason, so nobody learns more.
  for (const response of [
    await get('/api/auth/line-bindings/pending', cookie),
    await get(`/api/auth/line-bindings/staff/${self}`, cookie),
    await approve(own, self, { cookie }),
    await reject(own, '', { cookie }),
    await revoke(own, '', { cookie }),
    await approve(999_999, self, { cookie }),
    await send('nonsense/approve', {}, { cookie }),
  ]) {
    await expectRefusal(response, 403, 'FORBIDDEN');
  }
  expect((await list('/pending')).map(({ id }) => id)).toEqual([own]);
});

it('is closed to someone who is not signed in', async () => {
  const response = await get('/api/auth/line-bindings/pending');
  await expectRefusal(response, 401, 'UNAUTHENTICATED');
});
