import type { StaffIdentity } from '@shared/schemas/staff';
import type { TaskStatus } from '@shared/schemas/tasks';

/** Who is asking. `c.get('staff')` is one, with roles read from the database on this request. */
export type Actor = Pick<StaffIdentity, 'id' | 'roles'>;

/** What a rule needs to know about one item, for the kinds whose rules look at the item itself. */
interface Items {
  task: {
    /** `null` for an Imported Task. */
    creatorId: number | null;
    status: TaskStatus;
  };
  attachment: {
    uploaderId: number;
    /** Of its Task. `null` for an Imported Task. */
    creatorId: number | null;
  };
}

type Rule<Item = unknown> = (actor: Actor, item: Item) => boolean;

const isAdmin: Rule = ({ roles }) => roles.includes('admin');
const isScheduleManager: Rule = ({ roles }) => roles.includes('schedule_manager');
const isAdminOrScheduleManager: Rule = (actor, item) =>
  isAdmin(actor, item) || isScheduleManager(actor, item);
const isCreatorOrScheduleManager: Rule<Items['task']> = (actor, item) =>
  item.creatorId === actor.id || isScheduleManager(actor, item);
/** Nothing turns a Task back into a draft, so a draft is one that was never confirmed. */
const isCreatorOfDraftOrScheduleManager: Rule<Items['task']> = (actor, item) =>
  item.status === 'draft'
    ? isCreatorOrScheduleManager(actor, item)
    : isScheduleManager(actor, item);
/** A file that someone else attached is not the creator's to take out. */
const isUploaderInOwnTaskOrScheduleManager: Rule<Items['attachment']> = (actor, item) =>
  (item.uploaderId === actor.id && item.creatorId === actor.id) || isScheduleManager(actor, item);

// The permission table: for each kind of item, who may do what. Whatever it does not name is refused.
const RULES = {
  /** The history names people by id, and those who have left are in no other list a manager can read. */
  staff: { manage: isAdmin, readEveryName: isAdminOrScheduleManager },
  role_grant: { manage: isAdmin },
  line_binding: { manage: isAdmin },
  department: { manage: isAdmin },
  employment_type: { manage: isAdmin },
  audit_log: { read: isAdmin, readOfTasks: isAdminOrScheduleManager },
  /** The creator of a draft reads it too, which the queries of `tasks` check row by row. */
  schedule: { readEveryDraft: isScheduleManager },
  /** Being an Assignee gives no right, and neither does being an admin. */
  task: {
    edit: isCreatorOrScheduleManager,
    changeStatus: isCreatorOrScheduleManager,
    delete: isCreatorOfDraftOrScheduleManager,
    attach: isCreatorOrScheduleManager,
  },
  attachment: { remove: isUploaderInOwnTaskOrScheduleManager },
} satisfies Record<string, Record<string, Rule<never>>>;

type ResourceType = keyof typeof RULES;

/** What the action is about, with what its rules need to know about it. */
export type Resource<Type extends ResourceType = ResourceType> = {
  type: Type;
} & (Type extends keyof Items ? Items[Type] : unknown);

/** What the table names for this kind of item. */
export type Action<Type extends ResourceType> = keyof (typeof RULES)[Type] & string;

/** Whether this person may do this to this item. */
export function can<Type extends ResourceType>(
  actor: Actor,
  action: Action<Type>,
  resource: Resource<Type>,
): boolean {
  // `Resource` makes the caller give what the rules of this kind of item need.
  const rules = RULES[resource.type] as Partial<Record<string, Rule<Resource<Type>>>>;
  return rules[action]?.(actor, resource) ?? false;
}
