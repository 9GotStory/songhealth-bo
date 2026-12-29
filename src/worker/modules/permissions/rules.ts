import type { StaffIdentity } from '@shared/schemas/staff';

/** Who is asking. `c.get('staff')` is one, with roles read from the database on this request. */
export type Actor = Pick<StaffIdentity, 'id' | 'roles'>;

type Rule = (actor: Actor) => boolean;

const isAdmin: Rule = ({ roles }) => roles.includes('admin');
const isScheduleManager: Rule = ({ roles }) => roles.includes('schedule_manager');

// The permission table: for each kind of item, who may do what. Whatever it does not name is refused.
const RULES = {
  staff: { manage: isAdmin },
  role_grant: { manage: isAdmin },
  line_binding: { manage: isAdmin },
  department: { manage: isAdmin },
  employment_type: { manage: isAdmin },
  audit_log: { read: isAdmin },
  /** The creator of a draft reads it too, which the queries of `tasks` check row by row. */
  task: { readEveryDraft: isScheduleManager },
} satisfies Record<string, Record<string, Rule>>;

type ResourceType = keyof typeof RULES;

/** What the action is about. A rule that depends on the item itself adds its fields here. */
export interface Resource<Type extends ResourceType = ResourceType> {
  type: Type;
}

/** What the table names for this kind of item. */
export type Action<Type extends ResourceType> = keyof (typeof RULES)[Type] & string;

/** Whether this person may do this to this item. */
export function can<Type extends ResourceType>(
  actor: Actor,
  action: Action<Type>,
  resource: Resource<Type>,
): boolean {
  const rules: Partial<Record<string, Rule>> = RULES[resource.type];
  return rules[action]?.(actor) ?? false;
}
