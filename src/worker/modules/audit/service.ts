import type { ChangeList, ChangeQuery } from '@shared/schemas/audit';
import { can, type Actor } from '../permissions';
import { listChanges } from './repository';

/**
 * The history as far as this person may read it. Whoever may not read all of it finds what happened to
 * Tasks and their files and nothing else, whatever they ask for.
 */
export async function readChanges(
  db: D1Database,
  query: ChangeQuery,
  staff: Actor,
): Promise<ChangeList> {
  if (can(staff, 'read', { type: 'audit_log' })) {
    return listChanges(db, query);
  }
  const { type = 'task' } = query;
  return type === 'task' || type === 'attachment'
    ? listChanges(db, { ...query, type })
    : { changes: [], nextBefore: null };
}
