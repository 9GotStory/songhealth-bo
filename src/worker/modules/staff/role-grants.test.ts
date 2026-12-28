import { staffRecordResponseSchema } from '@shared/schemas/staff';
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { historyLength, historyOf, withoutHistory } from '../../test/audit';
import { errorCodeOf, get, sendJson, signInAs } from '../../test/client';
import { envWithOverlap } from '../../test/overlap';
import { addStaff } from '../../test/staff';

let adminId = 0;
let admin = '';

beforeEach(async () => {
  // Who else is an admin decides what is allowed, so each test starts with one.
  await env.DB.prepare('DELETE FROM role_grants').run();
  adminId = await addStaff({ roles: ['admin'] });
  admin = await signInAs(adminId);
});

type Options = Parameters<typeof sendJson>[3];

const grant = (id: number, role: string, options: Options = {}) =>
  sendJson('PUT', `/api/staff/${id}/roles/${role}`, undefined, { cookie: admin, ...options });

const revoke = (id: number, role: string, options: Options = {}) =>
  sendJson('DELETE', `/api/staff/${id}/roles/${role}`, undefined, { cookie: admin, ...options });

const leave = (id: number, options: Options = {}) =>
  sendJson('PATCH', `/api/staff/${id}`, { status: 'inactive' }, { cookie: admin, ...options });

const rolesIn = async (response: Response) =>
  staffRecordResponseSchema.parse(await response.json()).staff.roles;

async function rolesOf(id: number) {
  const response = await get(`/api/staff/${id}`, admin);
  expect(response.status).toBe(200);
  return rolesIn(response);
}

describe('giving a Role Grant', () => {
  it('lets one person hold several', async () => {
    const id = await addStaff();

    const response = await grant(id, 'schedule_manager');
    expect(response.status).toBe(200);
    expect(await rolesIn(response)).toEqual(['schedule_manager']);
    expect(await rolesIn(await grant(id, 'admin'))).toEqual(['admin', 'schedule_manager']);
    expect(await rolesOf(id)).toEqual(['admin', 'schedule_manager']);
  });

  it('leaves one row of history each, and remembers who gave it', async () => {
    const id = await addStaff();
    const before = await historyLength();
    await grant(id, 'schedule_manager');

    expect(await historyOf('role_grant', id)).toEqual([
      {
        actor: adminId,
        action: 'role_grant.create',
        before: null,
        after: { role: 'schedule_manager' },
      },
    ]);
    expect(await historyLength()).toBe((before ?? 0) + 1);
    // No route tells this yet.
    const giver = await env.DB.prepare(
      'SELECT granted_by_staff_id AS giver FROM role_grants WHERE staff_id = ?1',
    )
      .bind(id)
      .first('giver');
    expect(giver).toBe(adminId);
  });

  it('changes nothing for someone who holds it already', async () => {
    const id = await addStaff({ roles: ['schedule_manager'] });
    const before = await historyLength();

    const response = await grant(id, 'schedule_manager');
    expect(response.status).toBe(200);
    expect(await rolesIn(response)).toEqual(['schedule_manager']);
    expect(await historyLength()).toBe(before);
  });
});

describe('taking a Role Grant away', () => {
  it('leaves the other one, and one row of history', async () => {
    const id = await addStaff({ roles: ['admin', 'schedule_manager'] });
    const before = await historyLength();

    const response = await revoke(id, 'admin');
    expect(response.status).toBe(200);
    expect(await rolesIn(response)).toEqual(['schedule_manager']);
    expect(await rolesOf(id)).toEqual(['schedule_manager']);
    expect(await historyOf('role_grant', id)).toEqual([
      { actor: adminId, action: 'role_grant.delete', before: { role: 'admin' }, after: null },
    ]);
    expect(await historyLength()).toBe((before ?? 0) + 1);
  });

  it('counts from the next request of that person, who stays signed in', async () => {
    const id = await addStaff({ roles: ['admin'] });
    const cookie = await signInAs(id);
    expect((await get('/api/staff', cookie)).status).toBe(200);

    await revoke(id, 'admin');

    const refused = await get('/api/staff', cookie);
    expect(refused.status).toBe(403);
    expect(await errorCodeOf(refused)).toBe('FORBIDDEN');
    // The menu follows the roles in this answer.
    const session = await get('/api/auth/session', cookie);
    expect(session.status).toBe(200);
    expect(await session.json()).toMatchObject({ staff: { id, roles: [] } });
  });

  it('changes nothing for someone who does not hold it', async () => {
    const id = await addStaff({ roles: ['schedule_manager'] });
    const before = await historyLength();
    const response = await revoke(id, 'admin');
    expect(response.status).toBe(200);
    expect(await rolesIn(response)).toEqual(['schedule_manager']);
    expect(await historyLength()).toBe(before);
  });

  it('lets an admin give up their own while another one stays', async () => {
    await addStaff({ roles: ['admin'] });
    expect((await revoke(adminId, 'admin')).status).toBe(200);
    expect((await get('/api/staff', admin)).status).toBe(403);
  });
});

describe('the last admin', () => {
  const attempts: [string, typeof leave][] = [
    ['losing the Role Grant', (id, options) => revoke(id, 'admin', options)],
    ['no longer working here', leave],
  ];
  const state = async (id: number) => ({
    person: await (await get(`/api/staff/${id}`, admin)).json(),
    history: await historyLength(),
  });

  // Neither of them can sign in and manage the system, or neither is an admin.
  const addOthers = async () => {
    await addStaff({ roles: ['admin'], status: 'inactive' });
    await addStaff({ roles: ['schedule_manager'] });
  };

  it.each(attempts)('is kept from %s', async (_what, attempt) => {
    await addOthers();
    const before = await state(adminId);

    const response = await attempt(adminId);
    expect(response.status).toBe(409);
    expect(await errorCodeOf(response)).toBe('LAST_ADMIN');
    expect(await state(adminId)).toEqual(before);
  });

  it.each(attempts)('is only counted at the moment of %s', async (_what, attempt) => {
    const other = await addStaff({ roles: ['admin'] });
    // The other admin leaves after this request was let in and before it writes.
    const bindings = envWithOverlap(async () => {
      expect((await leave(other)).status).toBe(200);
    });

    const response = await attempt(adminId, { bindings });
    expect(response.status).toBe(409);
    expect(await errorCodeOf(response)).toBe('LAST_ADMIN');
    expect(await rolesOf(adminId)).toEqual(['admin']);
  });

  it.each(attempts)('leaves room for %s once there is another admin', async (_what, attempt) => {
    await grant(await addStaff(), 'admin');
    expect((await attempt(adminId)).status).toBe(200);
  });

  it('can lose another Role Grant and have other details changed', async () => {
    await grant(adminId, 'schedule_manager');
    expect(await rolesIn(await revoke(adminId, 'schedule_manager'))).toEqual(['admin']);
    const change = { lastName: 'เปลี่ยนแล้ว', status: 'active' };
    const response = await sendJson('PATCH', `/api/staff/${adminId}`, change, { cookie: admin });
    expect(response.status).toBe(200);
  });

  it('is not someone who left: their Role Grant can go', async () => {
    const left = await addStaff({ roles: ['admin'], status: 'inactive' });
    expect(await rolesIn(await revoke(left, 'admin'))).toEqual([]);
  });
});

it.each([
  ['someone without a Role Grant', []],
  ['a schedule manager', ['schedule_manager']],
])('is closed to %s', async (_who, roles) => {
  const self = await addStaff({ roles });
  const cookie = await signInAs(self);
  const history = await historyLength();

  // What does not exist is refused for the same reason, so nobody learns more.
  for (const response of [
    await grant(self, 'admin', { cookie }),
    await grant(999_999, 'admin', { cookie }),
    await grant(self, 'super_admin', { cookie }),
    await revoke(adminId, 'admin', { cookie }),
    await revoke(999_999, 'nonsense', { cookie }),
  ]) {
    expect(response.status).toBe(403);
    expect(await errorCodeOf(response)).toBe('FORBIDDEN');
  }
  expect(await historyLength()).toBe(history);
  expect(await rolesOf(self)).toEqual(roles);
});

it('says so when there is no such person or no such role', async () => {
  for (const attempt of [grant, revoke]) {
    const nobody = await attempt(999_999, 'admin');
    expect(nobody.status).toBe(404);
    expect(await errorCodeOf(nobody)).toBe('STAFF_NOT_FOUND');

    const unknown = await attempt(adminId, 'super_admin');
    expect(unknown.status).toBe(400);
    expect(await errorCodeOf(unknown)).toBe('VALIDATION_ERROR');
  }
});

it('changes nothing when its history cannot be written', async () => {
  const id = await addStaff({ roles: ['admin'] });
  expect((await withoutHistory(() => grant(id, 'schedule_manager'))).status).toBe(500);
  expect((await withoutHistory(() => revoke(id, 'admin'))).status).toBe(500);
  expect(await rolesOf(id)).toEqual(['admin']);
});
