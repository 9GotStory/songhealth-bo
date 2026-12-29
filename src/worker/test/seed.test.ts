import { localStaffResponseSchema } from '@shared/schemas/auth';
import { monthScheduleResponseSchema, type Task } from '@shared/schemas/tasks';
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

it('gives a developer a task of every kind, around today', async () => {
  await runSeed();
  const manager = await numberFrom(
    "SELECT staff_id AS value FROM role_grants WHERE role = 'schedule_manager'",
  );
  const cookie = await signInAs(manager ?? 0);
  // Thai time. The samples reach from last month to next month at most.
  const now = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const today = now.toISOString().slice(0, 10);
  const months = [-1, 0, 1].map((step) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + step)).toISOString().slice(0, 7),
  );
  const tasks: Task[] = [];
  for (const month of months) {
    const response = await get(`/api/tasks?month=${month}`, cookie);
    tasks.push(...monthScheduleResponseSchema.parse(await response.json()).tasks);
  }

  const kinds: Record<string, (task: Task) => boolean> = {
    draft: ({ status }) => status === 'draft',
    confirmed: ({ status }) => status === 'confirmed',
    cancelled: ({ status }) => status === 'cancelled',
    'several days': ({ startDate, endDate }) => startDate < endDate,
    'the whole day': ({ startTime }) => startTime === null,
    'no end time': ({ startTime, endTime }) => startTime !== null && endTime === null,
    'for everyone': ({ isAllStaff }) => isAllStaff,
    'several assignees': ({ assignees }) => assignees.length > 1,
    'without a creator': ({ creator }) => creator === null,
    today: ({ startDate }) => startDate === today,
  };
  const missing = Object.keys(kinds).filter((kind) => !tasks.some(kinds[kind]!));
  expect(missing).toEqual([]);
});

it('adds nothing when it runs again', async () => {
  const total = `SELECT (SELECT count(*) FROM staff) + (SELECT count(*) FROM departments)
    + (SELECT count(*) FROM employment_types) + (SELECT count(*) FROM role_grants)
    + (SELECT count(*) FROM staff_assigned_positions)
    + (SELECT count(*) FROM tasks) + (SELECT count(*) FROM task_assignees) AS value`;
  await runSeed();
  const before = await numberFrom(total);
  await runSeed();
  expect(await numberFrom(total)).toBe(before);
});

it('brings a deleted sample back as a task of its own when it runs again', async () => {
  await runSeed();
  const sample = "SELECT id AS value FROM tasks WHERE public_id = 'sample-8'";
  const deleted = await numberFrom(sample);
  await env.DB.prepare("DELETE FROM tasks WHERE public_id = 'sample-8'").run();
  await runSeed();
  expect(await numberFrom(sample)).toBeGreaterThan(deleted ?? 0);
});
