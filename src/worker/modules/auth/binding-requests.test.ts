import { lineBindingResponseSchema, lineSignInResponseSchema } from '@shared/schemas/auth';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorCodeOf, get, sendJson, signInAs } from '../../test/client';
import { addLineBinding, fakeLine, lineEnv } from '../../test/line';
import { addStaff } from '../../test/staff';

const NOON = new Date('2027-01-04T05:00:00.000Z');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOON });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Lets one address send more than the limit on sign-in requests, which has its own tests. */
const bindings: Cloudflare.Env = {
  ...lineEnv,
  SIGN_IN_LIMITER: { limit: async () => ({ success: true }) },
};

interface Request {
  idToken?: string;
  staffCode?: string;
  requestId?: string;
}

const send = (request: Request = {}) =>
  sendJson(
    'POST',
    '/api/auth/line/binding-requests',
    { idToken: 'token', staffCode: 'EX900', requestId: crypto.randomUUID(), ...request },
    { bindings },
  );

const withdraw = (idToken = 'token') =>
  sendJson('POST', '/api/auth/line/binding-requests/withdraw', { idToken }, { bindings });

const signIn = () => sendJson('POST', '/api/auth/line/sign-in', { idToken: 'token' }, { bindings });

/** What the database keeps of an account's requests, oldest first. No page shows all of it yet. */
async function storedRequestsOf(lineUserId: string) {
  const { results } = await env.DB.prepare(
    `SELECT staff_id AS staffId, entered_staff_code AS enteredCode, line_display_name AS displayName,
            status, requested_at AS requestedAt, reviewed_at AS reviewedAt
       FROM line_bindings WHERE line_user_id = ?1 ORDER BY id`,
  )
    .bind(lineUserId)
    .all();
  return results;
}

describe('sending a Binding Request', () => {
  it('keeps the request for an admin, and tells the sender that it waits', async () => {
    fakeLine({ token: { userId: 'U-new', displayName: 'ชื่อใน LINE' } });
    const staffId = await addStaff({ code: 'EX901' });

    const response = await send({ staffCode: ' ex901 ' });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({ outcome: 'pending' });
    expect(lineSignInResponseSchema.safeParse(body).success).toBe(true);
    expect(response.headers.getSetCookie()).toEqual([]);

    expect(await storedRequestsOf('U-new')).toEqual([
      {
        staffId,
        enteredCode: 'ex901',
        displayName: 'ชื่อใน LINE',
        status: 'pending',
        requestedAt: NOON.toISOString(),
        reviewedAt: null,
      },
    ]);
  });

  it('answers the same, to the letter, whatever the code matches', async () => {
    await addStaff({ code: 'EX910' });
    const inactiveId = await addStaff({ code: 'EX911', status: 'inactive' });

    const answers: unknown[] = [];
    for (const staffCode of ['EX910', 'NO-SUCH-CODE', 'EX911']) {
      fakeLine({ token: { userId: `U-asks-for-${staffCode}` } });
      const sent = await send({ staffCode });
      const later = await signIn();
      answers.push([
        sent.status,
        [...sent.headers],
        await sent.text(),
        later.status,
        [...later.headers],
        await later.text(),
      ]);
    }
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);

    expect(await storedRequestsOf('U-asks-for-NO-SUCH-CODE')).toMatchObject([
      { staffId: null, enteredCode: 'NO-SUCH-CODE', status: 'pending' },
    ]);
    expect(await storedRequestsOf('U-asks-for-EX911')).toMatchObject([{ staffId: inactiveId }]);
  });

  it('refuses a second request while the first one waits, and says why', async () => {
    fakeLine({ token: { userId: 'U-impatient' } });
    await send({ staffCode: 'FIRST' });

    const response = await send({ staffCode: 'SECOND' });
    expect(response.status).toBe(409);
    expect(await errorCodeOf(response)).toBe('BINDING_REQUEST_PENDING');
    expect(await storedRequestsOf('U-impatient')).toMatchObject([{ enteredCode: 'FIRST' }]);
  });

  it.each(['active', 'inactive'] as const)(
    'refuses a request from an account that is bound to %s Staff, and says why',
    async (status) => {
      const lineUserId = `U-bound-${status}`;
      fakeLine({ token: { userId: lineUserId } });
      await addLineBinding({ lineUserId, staffId: await addStaff({ status }), status: 'approved' });

      const response = await send();
      expect(response.status).toBe(409);
      expect(await errorCodeOf(response)).toBe('LINE_ACCOUNT_BOUND');
      expect(await storedRequestsOf(lineUserId)).toHaveLength(1);
    },
  );

  it('lets an account ask again after a rejection or a revocation', async () => {
    for (const status of ['rejected', 'revoked'] as const) {
      const lineUserId = `U-again-${status}`;
      fakeLine({ token: { userId: lineUserId } });
      await addLineBinding({ lineUserId, staffId: await addStaff(), status });
      expect(await (await send()).json()).toEqual({ outcome: 'pending' });
    }
  });

  it('lets two accounts ask for the same Staff at the same time', async () => {
    const staffId = await addStaff({ code: 'EX920' });
    for (const userId of ['U-owner', 'U-impostor']) {
      fakeLine({ token: { userId } });
      expect(await (await send({ staffCode: 'EX920' })).json()).toEqual({ outcome: 'pending' });
      expect(await storedRequestsOf(userId)).toMatchObject([{ staffId, status: 'pending' }]);
    }
  });

  it('keeps a request that arrives twice only once, and answers both times the same', async () => {
    fakeLine({ token: { userId: 'U-slow-network' } });
    const requestId = crypto.randomUUID();

    const [first, second] = await Promise.all([send({ requestId }), send({ requestId })]);
    expect(await first.json()).toEqual({ outcome: 'pending' });
    expect(await second.json()).toEqual({ outcome: 'pending' });
    expect(await storedRequestsOf('U-slow-network')).toHaveLength(1);
  });

  it('does not take the request ID of another account for a repeat', async () => {
    const requestId = crypto.randomUUID();
    fakeLine({ token: { userId: 'U-first' }, other: { userId: 'U-second' } });
    await send({ requestId });

    const response = await send({ requestId, idToken: 'other' });
    expect(response.status).toBe(409);
    expect(await errorCodeOf(response)).toBe('CHANGED_MEANWHILE');
    expect(await storedRequestsOf('U-second')).toEqual([]);
  });

  describe('limit of 5 requests an hour', () => {
    const minutesAgo = (minutes: number) =>
      new Date(NOON.getTime() - minutes * 60_000).toISOString();

    it('refuses the sixth, counting every status, until an hour after the first', async () => {
      const lineUserId = 'U-guesses';
      fakeLine({ token: { userId: lineUserId }, other: { userId: 'U-someone-else' } });
      const staffId = await addStaff();
      const statuses = ['withdrawn', 'rejected', 'revoked', 'withdrawn', 'rejected'] as const;
      for (const [index, status] of statuses.entries()) {
        const requestedAt = minutesAgo(59 - index);
        await addLineBinding({ lineUserId, staffId, status, requestedAt });
      }

      const refused = await send();
      expect(refused.status).toBe(429);
      expect(await errorCodeOf(refused)).toBe('TOO_MANY_BINDING_REQUESTS');
      expect(await storedRequestsOf(lineUserId)).toHaveLength(5);
      expect((await send({ idToken: 'other' })).status).toBe(200);

      vi.setSystemTime(new Date(NOON.getTime() + 60_000));
      expect((await send()).status).toBe(200);
    });

    it('still answers a repeat of the fifth', async () => {
      const lineUserId = 'U-fifth';
      fakeLine({ token: { userId: lineUserId } });
      for (let request = 1; request <= 4; request += 1) {
        await addLineBinding({ lineUserId, status: 'withdrawn', requestedAt: minutesAgo(10) });
      }
      const requestId = crypto.randomUUID();
      await send({ requestId });
      expect((await send({ requestId })).status).toBe(200);
    });
  });

  it('checks the token with LINE every time, and keeps nothing without its word', async () => {
    const line = fakeLine({ token: { userId: 'U-checked' } });
    await send();
    await send();
    expect(line).toHaveBeenCalledTimes(2);

    const rejected = await send({ idToken: 'made-up' });
    expect(rejected.status).toBe(401);
    expect(await errorCodeOf(rejected)).toBe('LINE_TOKEN_REJECTED');

    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Network connection lost'));
    const unavailable = await send();
    expect(unavailable.status).toBe(503);
    expect(await errorCodeOf(unavailable)).toBe('LINE_UNAVAILABLE');
    expect(await storedRequestsOf('U-checked')).toHaveLength(1);
  });

  it('accepts an account whose name LINE does not tell', async () => {
    fakeLine({ token: { userId: 'U-nameless', displayName: null } });
    expect((await send()).status).toBe(200);
    expect(await storedRequestsOf('U-nameless')).toMatchObject([{ displayName: '' }]);
  });

  it.each([
    ['without a code', { staffCode: '  ' }],
    ['with a code longer than any', { staffCode: 'A'.repeat(51) }],
    ['with a request ID that is not one', { requestId: '1' }],
    ['without a token', { idToken: '' }],
  ])('does not ask LINE about a request %s', async (_name, invalid) => {
    const line = fakeLine({ token: { userId: 'U-invalid' } });
    const response = await send(invalid);
    expect(response.status).toBe(400);
    expect(await errorCodeOf(response)).toBe('VALIDATION_ERROR');
    expect(line).not.toHaveBeenCalled();
  });
});

describe('withdrawing a Binding Request', () => {
  it('keeps the request as withdrawn, with the time, and lets the sender ask again', async () => {
    fakeLine({ token: { userId: 'U-mistyped' } });
    await send({ staffCode: 'WRONG' });
    vi.setSystemTime(new Date('2027-01-04T05:10:00.000Z'));

    const response = await withdraw();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ outcome: 'unbound' });

    expect(await (await send({ staffCode: 'RIGHT' })).json()).toEqual({ outcome: 'pending' });
    expect(await storedRequestsOf('U-mistyped')).toMatchObject([
      { enteredCode: 'WRONG', status: 'withdrawn', reviewedAt: '2027-01-04T05:10:00.000Z' },
      { enteredCode: 'RIGHT', status: 'pending', reviewedAt: null },
    ]);
  });

  it('leaves the requests of other accounts alone', async () => {
    fakeLine({ token: { userId: 'U-waiting' }, other: { userId: 'U-meddler' } });
    await send();

    expect(await (await withdraw('other')).json()).toEqual({ outcome: 'unbound' });
    expect(await storedRequestsOf('U-waiting')).toMatchObject([{ status: 'pending' }]);
  });

  it('changes nothing that an admin has decided, and tells what it was', async () => {
    const staffId = await addStaff();
    fakeLine({ token: { userId: 'U-approved-already' }, other: { userId: 'U-rejected-already' } });
    await addLineBinding({ lineUserId: 'U-approved-already', staffId, status: 'approved' });
    await addLineBinding({ lineUserId: 'U-rejected-already', status: 'rejected' });

    expect(await (await withdraw()).json()).toMatchObject({ outcome: 'signed-in' });
    expect(await storedRequestsOf('U-approved-already')).toMatchObject([{ status: 'approved' }]);
    expect(await (await withdraw('other')).json()).toMatchObject({ outcome: 'rejected' });
    expect(await storedRequestsOf('U-rejected-already')).toMatchObject([{ status: 'rejected' }]);
  });

  it('withdraws nothing without the word of LINE', async () => {
    fakeLine({ token: { userId: 'U-safe' } });
    await send();
    const response = await withdraw('made-up');
    expect(response.status).toBe(401);
    expect(await errorCodeOf(response)).toBe('LINE_TOKEN_REJECTED');
    expect(await storedRequestsOf('U-safe')).toMatchObject([{ status: 'pending' }]);
  });
});

it.each([
  ['/api/auth/line/binding-requests', { staffCode: 'EX900', requestId: crypto.randomUUID() }],
  ['/api/auth/line/binding-requests/withdraw', {}],
])('counts a request to %s in the limit of its IP address', async (path, body) => {
  const line = fakeLine({ token: { userId: 'U-many' } });
  const full = { ...bindings, SIGN_IN_LIMITER: { limit: async () => ({ success: false }) } };
  const response = await sendJson('POST', path, { idToken: 'token', ...body }, { bindings: full });
  expect(response.status).toBe(429);
  expect(await errorCodeOf(response)).toBe('RATE_LIMITED');
  expect(line).not.toHaveBeenCalled();
});

describe('the LINE account of the person signed in', () => {
  const myBinding = async (staffId: number) => {
    const response = await get('/api/auth/line/binding', await signInAs(staffId));
    expect(response.status).toBe(200);
    return lineBindingResponseSchema.parse(await response.json());
  };

  it('is told by its name in LINE, never by its user ID', async () => {
    const staffId = await addStaff();
    const before = { staffId, status: 'revoked', displayName: 'บัญชีเก่า' } as const;
    await addLineBinding({ ...before, lineUserId: 'U-old' });
    const current = { staffId, status: 'approved', displayName: 'บัญชีใหม่' } as const;
    await addLineBinding({ ...current, lineUserId: 'U-current' });

    expect(await myBinding(staffId)).toEqual({ binding: { displayName: 'บัญชีใหม่' } });
  });

  it('is null for someone who has none', async () => {
    const staffId = await addStaff();
    await addLineBinding({ lineUserId: 'U-only-asked', staffId, status: 'pending' });
    expect(await myBinding(staffId)).toEqual({ binding: null });
  });
});
