import { lineConfigResponseSchema, lineSignInResponseSchema } from '@shared/schemas/auth';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../app';
import { APP_ORIGIN, errorCodeOf, get, sendJson, sessionCookieFrom } from '../../test/client';
import { addLineBinding, fakeLine, LINE_CHANNEL_ID, lineEnv } from '../../test/line';
import { envWithOverlap } from '../../test/overlap';
import { addStaff } from '../../test/staff';

afterEach(() => {
  vi.restoreAllMocks();
});

const signIn = (idToken: string, bindings = lineEnv) =>
  sendJson('POST', '/api/auth/line/sign-in', { idToken }, { bindings });

describe('sign-in with LINE', () => {
  it('gives a session to a LINE account whose LINE Binding is approved', async () => {
    fakeLine({ 'token-1': { userId: 'U-approved' } });
    const staffId = await addStaff({ firstName: 'ผูกแล้ว' });
    await addLineBinding({ lineUserId: 'U-approved', staffId, status: 'approved' });

    const response = await signIn('token-1');
    expect(response.status).toBe(200);
    const body = lineSignInResponseSchema.parse(await response.json());
    expect(body).toMatchObject({ outcome: 'signed-in', staff: { id: staffId } });

    const session = await get('/api/auth/session', sessionCookieFrom(response));
    expect(await session.json()).toMatchObject({ staff: { id: staffId } });
  });

  describe('tells an account without an approved LINE Binding its own status, without a session', () => {
    it.each([
      ['has never sent a request', 'unbound', []],
      ['waits for an admin', 'pending', ['pending']],
      ['was rejected', 'rejected', ['rejected']],
      ['withdrew the request, so it can send one again', 'unbound', ['withdrawn']],
      ['was bound until an admin revoked it', 'unbound', ['revoked']],
      ['asked again after a rejection', 'pending', ['rejected', 'pending']],
      ['was rejected again after a revocation', 'rejected', ['revoked', 'rejected']],
    ] as const)('when it %s', async (situation, outcome, history) => {
      const lineUserId = `U-${situation}`;
      fakeLine({ token: { userId: lineUserId } });
      const staffId = await addStaff();
      // Added newest first, so the order can only come from the time of each request.
      for (const [index, status] of [...history.entries()].reverse()) {
        const requestedAt = `2027-01-0${index + 1}T00:00:00.000Z`;
        await addLineBinding({ lineUserId, staffId, status, requestedAt });
      }

      const response = await signIn('token');
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body).toEqual(outcome === 'rejected' ? { outcome, note: '' } : { outcome });
      expect(lineSignInResponseSchema.safeParse(body).success).toBe(true);
      expect(response.headers.getSetCookie()).toEqual([]);
    });
  });

  it('tells a rejected account what the admin wrote about its latest request', async () => {
    fakeLine({ token: { userId: 'U-noted' } });
    const rejected = { lineUserId: 'U-noted', status: 'rejected' } as const;
    await addLineBinding({ ...rejected, note: 'ครั้งก่อน', requestedAt: '2027-01-01T00:00:00.000Z' });
    await addLineBinding({
      ...rejected,
      note: 'รหัสไม่ตรง',
      requestedAt: '2027-01-02T00:00:00.000Z',
    });
    expect(await (await signIn('token')).json()).toEqual({
      outcome: 'rejected',
      note: 'รหัสไม่ตรง',
    });
  });

  it('answers the same for a pending request whose code matches no one', async () => {
    fakeLine({ token: { userId: 'U-wrong-code' } });
    await addLineBinding({ lineUserId: 'U-wrong-code', staffId: null, status: 'pending' });
    expect(await (await signIn('token')).json()).toEqual({ outcome: 'pending' });
  });

  it('refuses an inactive person, and lets them in with the same account once active again', async () => {
    fakeLine({ token: { userId: 'U-returning' } });
    const staffId = await addStaff({ status: 'inactive' });
    await addLineBinding({ lineUserId: 'U-returning', staffId, status: 'approved' });

    const refused = await signIn('token');
    expect(await refused.json()).toEqual({ outcome: 'inactive' });
    expect(refused.headers.getSetCookie()).toEqual([]);

    await env.DB.prepare("UPDATE staff SET status = 'active' WHERE id = ?1").bind(staffId).run();
    expect(await (await signIn('token')).json()).toMatchObject({ outcome: 'signed-in' });
  });

  describe('with a bound account', () => {
    beforeEach(async () => {
      const staffId = await addStaff();
      await env.DB.prepare('DELETE FROM line_bindings').run();
      await addLineBinding({ lineUserId: 'U-bound', staffId, status: 'approved' });
    });

    it.each([
      ['has expired', { userId: 'U-bound', expired: true }],
      ['was issued for another channel', { userId: 'U-bound', channelId: '9999999999' }],
      ['LINE never issued', undefined],
    ])('refuses a token that %s', async (_name, issued) => {
      fakeLine(issued ? { token: issued } : {});

      const response = await signIn('token');
      expect(response.status).toBe(401);
      expect(await errorCodeOf(response)).toBe('LINE_TOKEN_REJECTED');
      expect(response.headers.getSetCookie()).toEqual([]);
    });

    it.each<[string, () => Promise<Response>]>([
      ['cannot be reached', () => Promise.reject(new TypeError('Network connection lost'))],
      ['does not answer in time', () => Promise.reject(new DOMException('', 'TimeoutError'))],
      ['fails', async () => new Response('Bad gateway', { status: 502 })],
      ['refuses to serve more requests', async () => Response.json({}, { status: 429 })],
      ['answers something else', async () => new Response('<html></html>')],
      ['answers without a user ID', async () => Response.json({ aud: LINE_CHANNEL_ID })],
    ])('says that LINE is the problem when it %s', async (_name, answer) => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.spyOn(globalThis, 'fetch').mockImplementation(answer);

      const response = await signIn('secret-token');
      expect(response.status).toBe(503);
      expect(await errorCodeOf(response)).toBe('LINE_UNAVAILABLE');
      expect(response.headers.getSetCookie()).toEqual([]);
      expect(consoleError).toHaveBeenCalledOnce();
      expect(JSON.stringify(consoleError.mock.calls)).not.toContain('secret-token');
    });

    it('gives up on LINE after 10 seconds', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort());
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
        init?.signal?.throwIfAborted();
        return Response.json({ sub: 'U-bound' });
      });

      expect(await errorCodeOf(await signIn('token'))).toBe('LINE_UNAVAILABLE');
      expect(timeout).toHaveBeenCalledWith(10_000);
    });

    it('takes the user ID from LINE, never from the browser', async () => {
      fakeLine({ token: { userId: 'U-stranger' } });
      const response = await sendJson(
        'POST',
        '/api/auth/line/sign-in',
        { idToken: 'token', userId: 'U-bound', sub: 'U-bound' },
        { bindings: lineEnv },
      );
      expect(await response.json()).toEqual({ outcome: 'unbound' });
    });

    it('does not ask LINE about a request without a token', async () => {
      const line = fakeLine({});
      for (const body of [{}, { idToken: '' }, { idToken: 'a'.repeat(5000) }]) {
        const response = await sendJson('POST', '/api/auth/line/sign-in', body, {
          bindings: lineEnv,
        });
        expect(response.status).toBe(400);
        expect(await errorCodeOf(response)).toBe('VALIDATION_ERROR');
      }
      expect(line).not.toHaveBeenCalled();
    });
  });
});

describe('limit on sign-in requests', () => {
  let lastAddress = 0;
  const signInFrom = (address: string) =>
    app.request(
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

  // The limiter counts by the minute on the clock, so a run that crosses into the next one starts over.
  it(
    'lets one IP address try 30 times a minute, and leaves the others alone',
    { retry: 2 },
    async () => {
      const line = fakeLine({ token: { userId: 'U-many' } });
      lastAddress += 1;
      const address = `192.0.2.${lastAddress}`;

      for (let request = 1; request <= 30; request += 1) {
        expect((await signInFrom(address)).status, `request ${request}`).toBe(200);
      }
      const refused = await signInFrom(address);
      expect(refused.status).toBe(429);
      expect(await errorCodeOf(refused)).toBe('RATE_LIMITED');
      expect(line).toHaveBeenCalledTimes(30);

      expect((await signInFrom('198.51.100.1')).status).toBe(200);
    },
  );
});

it('tells the page which LIFF app to open, without a session', async () => {
  const response = await get('/api/auth/line', '', { ...lineEnv, LINE_LIFF_ID: '1234567890-Test' });
  expect(response.status).toBe(200);
  expect(lineConfigResponseSchema.parse(await response.json())).toEqual({
    liffId: '1234567890-Test',
  });
});

it('gives no session when an admin revokes the LINE Binding during sign-in', async () => {
  const staffId = await addStaff();
  await addLineBinding({ lineUserId: 'U-revoked-meanwhile', staffId, status: 'approved' });
  fakeLine({ token: { userId: 'U-revoked-meanwhile' } });
  const bindings = envWithOverlap(async () => {
    await env.DB.prepare(
      "UPDATE line_bindings SET status = 'revoked' WHERE line_user_id = 'U-revoked-meanwhile'",
    ).run();
  });

  const response = await signIn('token', { ...lineEnv, DB: bindings.DB });
  expect(await response.json()).toEqual({ outcome: 'unbound' });
  expect(response.headers.getSetCookie()).toEqual([]);
  const sessions = await env.DB.prepare('SELECT 1 FROM sessions WHERE staff_id = ?1')
    .bind(staffId)
    .all();
  expect(sessions.results).toEqual([]);
});
