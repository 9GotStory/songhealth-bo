import { env } from 'cloudflare:workers';
import { vi } from 'vitest';

interface AuditRow {
  actor_kind: string;
  actor_staff_id: number | null;
  action: string;
  before_json: string | null;
  after_json: string | null;
  note: string;
}

/** The history of one item as it was written, oldest first. The route leaves out what it does not know. */
export async function historyOf(entityType: string, entityId: number) {
  const { results } = await env.DB.prepare(
    `SELECT actor_kind, actor_staff_id, action, before_json, after_json, note
       FROM audit_log WHERE entity_type = ?1 AND entity_id = ?2 ORDER BY id`,
  )
    .bind(entityType, String(entityId))
    .all<AuditRow>();
  return results.map((row) => ({
    actor: row.actor_staff_id,
    action: row.action,
    before: row.before_json && (JSON.parse(row.before_json) as unknown),
    after: row.after_json && (JSON.parse(row.after_json) as unknown),
    // Left out when nobody wrote one.
    ...(row.note && { note: row.note }),
  }));
}

/** How many changes the history holds altogether. */
export async function historyLength() {
  return env.DB.prepare('SELECT count(*) AS total FROM audit_log').first<number>('total');
}

/** Runs `attempt` while no history can be written. */
export async function withoutHistory<Result>(attempt: () => Result | Promise<Result>) {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await env.DB.prepare(
    `CREATE TRIGGER refuse_history BEFORE INSERT ON audit_log
     BEGIN SELECT RAISE(ABORT, 'no history today'); END`,
  ).run();
  try {
    return await attempt();
  } finally {
    await env.DB.prepare('DROP TRIGGER refuse_history').run();
    vi.restoreAllMocks();
  }
}
