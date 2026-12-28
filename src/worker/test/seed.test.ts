import { localStaffResponseSchema } from '@shared/schemas/auth';
import { env } from 'cloudflare:workers';
import { expect, it } from 'vitest';
import { get, sendJson, signInAs } from './client';

async function runSeed() {
  const statements = (env.TEST_SEED ?? '').split(/;\s*(?:\n|$)/).filter((sql) => sql.trim());
  expect(statements.length).toBeGreaterThan(0);
  await env.DB.batch(statements.map((sql) => env.DB.prepare(sql)));
}

const numberFrom = (sql: string) => env.DB.prepare(sql).first<number>('value');

it('gives a developer an admin and an ordinary person to sign in as, and someone who left', async () => {
  await runSeed();

  const { staff } = localStaffResponseSchema.parse(
    await (await get('/api/auth/local/staff')).json(),
  );
  const admin = staff.find(({ roles }) => roles.includes('admin'));
  const ordinary = staff.find(({ roles }) => roles.length === 0);
  for (const person of [admin, ordinary]) {
    const session = await get('/api/auth/session', await signInAs(person?.id ?? 0));
    expect(session.status).toBe(200);
  }

  const left = await numberFrom("SELECT id AS value FROM staff WHERE status = 'inactive'");
  expect(left).not.toBeNull();
  const refused = await sendJson('POST', '/api/auth/local/sign-in', { staffId: left });
  expect(refused.status).toBe(404);
});

it('adds nothing when it runs again', async () => {
  const total = `SELECT (SELECT count(*) FROM staff) + (SELECT count(*) FROM departments)
    + (SELECT count(*) FROM employment_types) + (SELECT count(*) FROM role_grants)
    + (SELECT count(*) FROM staff_assigned_positions) AS value`;
  await runSeed();
  const before = await numberFrom(total);
  await runSeed();
  expect(await numberFrom(total)).toBe(before);
});
