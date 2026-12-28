import { localStaffResponseSchema, sessionResponseSchema } from '@shared/schemas/auth';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../app';
import { get, sendJson, sessionCookieFrom, signInAs } from '../../test/client';
import { addStaff } from '../../test/staff';

const signIn = (staffId: number, bindings = env) =>
  sendJson('POST', '/api/auth/local/sign-in', { staffId }, { bindings });
const statusOf = async (cookie: string) => (await get('/api/auth/session', cookie)).status;

async function errorCodeOf(response: Response) {
  const body = (await response.json()) as { error: { code: string } };
  return body.error.code;
}

describe('session', () => {
  it('tells who is signed in, with department, positions and roles', async () => {
    const staffId = await addStaff({
      firstName: 'ตัวอย่าง',
      department: 'กลุ่มงานควบคุมโรค',
      assignedPositions: ['หัวหน้ากลุ่มงาน', 'เลขานุการ'],
      roles: ['schedule_manager', 'admin'],
    });

    const signedIn = await signIn(staffId);
    expect(signedIn.status).toBe(200);
    const session = await get('/api/auth/session', sessionCookieFrom(signedIn));
    expect(session.status).toBe(200);

    const expected = {
      staff: {
        id: staffId,
        name: 'นายตัวอย่าง ทดสอบ',
        department: 'กลุ่มงานควบคุมโรค',
        position: 'นักวิชาการสาธารณสุข',
        assignedPositions: ['หัวหน้ากลุ่มงาน', 'เลขานุการ'],
        roles: ['admin', 'schedule_manager'],
      },
    };
    const body = await session.json();
    expect(body).toEqual(expected);
    expect(await signedIn.json()).toEqual(expected);
    expect(sessionResponseSchema.safeParse(body).success).toBe(true);
  });

  it('describes a person without a department, an assigned position or a role', async () => {
    const response = await signIn(await addStaff());
    const body = sessionResponseSchema.parse(await response.json());
    expect(body.staff).toMatchObject({ department: null, assignedPositions: [], roles: [] });
  });

  it('reads details and roles again on every request', async () => {
    const staffId = await addStaff({ roles: ['admin'] });
    const cookie = await signInAs(staffId);

    await env.DB.batch([
      env.DB.prepare('DELETE FROM role_grants WHERE staff_id = ?1').bind(staffId),
      env.DB.prepare("UPDATE staff SET position = 'ตำแหน่งใหม่' WHERE id = ?1").bind(staffId),
    ]);

    const body = sessionResponseSchema.parse(await (await get('/api/auth/session', cookie)).json());
    expect(body.staff).toMatchObject({ position: 'ตำแหน่งใหม่', roles: [] });
  });

  it('is a random 256-bit cookie that scripts, other sites and other hosts cannot use', async () => {
    const staffId = await addStaff();
    const first = await signIn(staffId);
    const second = await signIn(staffId);

    expect(first.headers.getSetCookie()).toHaveLength(1);
    const [value, ...attributes] = (first.headers.getSetCookie()[0] ?? '').split('; ');
    expect(value).toMatch(/^__Host-session=[0-9a-f]{64}$/);
    expect(attributes.sort()).toEqual([
      'HttpOnly',
      'Max-Age=604800',
      'Path=/',
      'SameSite=Strict',
      'Secure',
    ]);
    expect(sessionCookieFrom(second)).not.toBe(value);
  });

  it('never reaches the database unhashed', async () => {
    const staffId = await addStaff();
    const token = (await signInAs(staffId)).split('=')[1] ?? '';
    const row = await env.DB.prepare('SELECT * FROM sessions WHERE staff_id = ?1')
      .bind(staffId)
      .first();
    expect(row).not.toBeNull();
    expect(JSON.stringify(row)).not.toContain(token);
  });

  it('does not work with an altered cookie, or with the stored hash as the cookie', async () => {
    const staffId = await addStaff();
    const cookie = await signInAs(staffId);
    const hash = await env.DB.prepare('SELECT token_hash FROM sessions WHERE staff_id = ?1')
      .bind(staffId)
      .first<string>('token_hash');

    expect(await statusOf(`${cookie.slice(0, -4)}zzzz`)).toBe(401);
    expect(await statusOf(`__Host-session=${hash}`)).toBe(401);
  });

  describe('with a set time', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-04T01:00:00.000Z') });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('lasts 7 days from sign-in, however much it is used', async () => {
      const cookie = await signInAs(await addStaff());

      vi.setSystemTime(new Date('2027-01-08T01:00:00.000Z'));
      expect(await statusOf(cookie)).toBe(200);
      vi.setSystemTime(new Date('2027-01-11T00:59:59.999Z'));
      const last = await get('/api/auth/session', cookie);
      expect(last.status).toBe(200);
      expect(last.headers.getSetCookie()).toEqual([]);

      vi.setSystemTime(new Date('2027-01-11T01:00:00.000Z'));
      expect(await statusOf(cookie)).toBe(401);
    });
  });

  it('ends when its row is deleted', async () => {
    const staffId = await addStaff();
    const cookie = await signInAs(staffId);
    await env.DB.prepare('DELETE FROM sessions WHERE staff_id = ?1').bind(staffId).run();
    expect(await statusOf(cookie)).toBe(401);
  });

  it('ends when the person becomes inactive, and does not come back with them', async () => {
    const staffId = await addStaff();
    const cookie = await signInAs(staffId);
    const setStatus = (status: string) =>
      env.DB.prepare('UPDATE staff SET status = ?1 WHERE id = ?2').bind(status, staffId).run();

    await setStatus('inactive');
    expect(await statusOf(cookie)).toBe(401);
    await setStatus('active');
    expect(await statusOf(cookie)).toBe(401);
  });

  // The trigger normally deletes the row. This is the check that remains if a row is ever left behind.
  it('does not work for an inactive person even while its row exists', async () => {
    const staffId = await addStaff({ status: 'inactive' });
    const token = 'a'.repeat(64);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
    const hash = Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('');
    const add = env.DB.prepare(
      "INSERT INTO sessions (token_hash, staff_id, expires_at) VALUES (?1, ?2, '2999-01-01T00:00:00.000Z')",
    );

    await add.bind(hash, staffId).run();
    expect(await statusOf(`__Host-session=${token}`)).toBe(401);

    // The same row works once the person is active, so only the status refused it above.
    await env.DB.prepare("UPDATE staff SET status = 'active' WHERE id = ?1").bind(staffId).run();
    expect(await statusOf(`__Host-session=${token}`)).toBe(200);
  });
});

describe('sign-out', () => {
  it('ends this session, clears the cookie, and leaves other browsers signed in', async () => {
    const staffId = await addStaff();
    const cookie = await signInAs(staffId);
    const otherBrowser = await signInAs(staffId);

    const response = await sendJson('POST', '/api/auth/sign-out', undefined, { cookie });
    expect(response.status).toBe(204);
    expect(response.headers.get('set-cookie')).toMatch(/^__Host-session=; Max-Age=0;/);

    expect(await statusOf(cookie)).toBe(401);
    expect(await statusOf(otherBrowser)).toBe(200);
  });
});

describe('local sign-in', () => {
  it('lists the active staff to choose from', async () => {
    const admin = await addStaff({ firstName: 'ผู้ดูแล', roles: ['admin'] });
    const inactive = await addStaff({ status: 'inactive' });

    const response = await get('/api/auth/local/staff');
    expect(response.status).toBe(200);
    const { staff } = localStaffResponseSchema.parse(await response.json());
    expect(staff).toContainEqual({
      id: admin,
      name: 'นายผู้ดูแล ทดสอบ',
      position: 'นักวิชาการสาธารณสุข',
      roles: ['admin'],
    });
    expect(staff.map(({ id }) => id)).not.toContain(inactive);
  });

  it.each([
    ['an inactive person', () => addStaff({ status: 'inactive' })],
    ['someone who does not exist', async () => 999_999],
  ])('refuses %s', async (_name, staffId) => {
    const response = await signIn(await staffId());
    expect(response.status).toBe(404);
    expect(await errorCodeOf(response)).toBe('STAFF_NOT_FOUND');
    expect(sessionCookieFrom(response)).toBe('');
  });

  it('answers an invalid choice with the standard error envelope', async () => {
    const response = await sendJson('POST', '/api/auth/local/sign-in', { staffId: 'EX001' });
    expect(response.status).toBe(400);
    expect(await errorCodeOf(response)).toBe('VALIDATION_ERROR');
  });

  // Anything but the local environment is refused, so a misspelled or missing name stays closed too.
  it.each(['staging', 'production', 'Local', ''])(
    'is refused when the environment is "%s"',
    async (APP_ENV) => {
      const bindings = { ...env, APP_ENV };
      const staffId = await addStaff();

      const attempt = await signIn(staffId, bindings);
      expect(attempt.status).toBe(403);
      expect(await errorCodeOf(attempt)).toBe('LOCAL_ONLY');
      expect(sessionCookieFrom(attempt)).toBe('');
      const invalid = await sendJson('POST', '/api/auth/local/sign-in', {}, { bindings });
      expect(invalid.status).toBe(403);

      const list = await get('/api/auth/local/staff', '', bindings);
      expect(list.status).toBe(403);
    },
  );
});

describe('requests that change data', () => {
  const signInFrom = async (headers: Record<string, string>) => {
    const body = JSON.stringify({ staffId: await addStaff() });
    return app.request(
      'https://office.example.com/api/auth/local/sign-in',
      { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body },
      env,
    );
  };

  it('are accepted from the app itself', async () => {
    expect((await signInFrom({ origin: 'https://office.example.com' })).status).toBe(200);
  });

  it.each([
    ['another site', { origin: 'https://evil.example' }],
    ['a sibling host', { origin: 'https://other.example.com' }],
    ['the same host without HTTPS', { origin: 'http://office.example.com' }],
    ['a sandboxed page', { origin: 'null' }],
    ['an unknown origin', {}],
  ])('are refused from %s', async (_name, headers) => {
    const response = await signInFrom(headers);
    expect(response.status).toBe(403);
    expect(await errorCodeOf(response)).toBe('FOREIGN_ORIGIN');
    expect(sessionCookieFrom(response)).toBe('');
  });

  it('do not sign anyone out from another site', async () => {
    const cookie = await signInAs(await addStaff());
    const response = await app.request(
      '/api/auth/sign-out',
      { method: 'POST', headers: { cookie, origin: 'https://evil.example' } },
      env,
    );
    expect(response.status).toBe(403);
    expect(await statusOf(cookie)).toBe(200);
  });
});
