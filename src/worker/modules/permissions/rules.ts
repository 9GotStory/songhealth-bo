import type { StaffIdentity } from '@shared/schemas/staff';

/** Who is asking. `c.get('staff')` is one, with roles read from the database on this request. */
export type Actor = Pick<StaffIdentity, 'id' | 'roles'>;

type Rule = (actor: Actor) => boolean;

const isAdmin: Rule = ({ roles }) => roles.includes('admin');

// The permission table: for each kind of item, who may do what. Whatever it does not name is refused.
const RULES = {
  staff: { manage: isAdmin },
  role_grant: { manage: isAdmin },
  department: { manage: isAdmin },
  employment_type: { manage: isAdmin },
} satisfies Record<string, Record<string, Rule>>;

/** What the action is about. A rule that depends on the item itself adds its fields here. */
export interface Resource {
  type: keyof typeof RULES;
}

export type Action = keyof (typeof RULES)[Resource['type']];

/** Whether this person may do this to this item. */
export function can(actor: Actor, action: Action, resource: Resource): boolean {
  return RULES[resource.type][action](actor);
}
