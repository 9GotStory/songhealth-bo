import { z } from 'zod';
import { attachmentValuesSchema } from './attachments';
import { lineBindingRecordSchema } from './auth';
import { categorySchema, roleSchema, staffRecordSchema } from './staff';
import { deletedTaskSchema } from './tasks';

/** The kinds of item that have a history. */
export const changedTypeSchema = z.enum([
  'staff',
  'line_binding',
  'role_grant',
  'department',
  'employment_type',
  'task',
]);

export type ChangedType = z.infer<typeof changedTypeSchema>;

const categoryValuesSchema = categorySchema
  .omit({ id: true })
  .extend({
    /** Its place in the list, from 1. Only a change of the entry tells it. */
    position: z.number().int().positive(),
  })
  .partial();

const entryFields = {
  id: z.number().int().positive(),
  /** In UTC. */
  occurredAt: z.iso.datetime(),
  actor: z.object({
    /** `owner` is the System Owner through a command, and `legacy` came from the Legacy System. */
    kind: z.enum(['staff', 'system', 'owner', 'legacy']),
    /** `null` when no Staff did it. */
    staffId: z.number().int().positive().nullable(),
  }),
  entityId: z.number().int().positive(),
  /** Why, when a reason was given. */
  note: z.string(),
};

/** What the history keeps about one kind of item. */
const entrySchema = <Type extends ChangedType, Action extends string, Values extends z.ZodType>(
  entityType: Type,
  actions: readonly Action[],
  values: Values,
) =>
  z.object({
    ...entryFields,
    entityType: z.literal(entityType),
    action: z.enum(actions),
    before: values.nullable(),
    after: values.nullable(),
  });

/**
 * One change. This is also the list of what may leave the Worker: a value that is not named here is
 * left out. Rows are never changed or deleted, so what an old one holds must stay valid here.
 */
export const changeSchema = z.discriminatedUnion('entityType', [
  entrySchema(
    'staff',
    ['staff.create', 'staff.update'],
    staffRecordSchema.omit({ id: true, roles: true }).partial(),
  ),
  /** Never the LINE user ID. */
  entrySchema(
    'line_binding',
    ['line_binding.approve', 'line_binding.reject', 'line_binding.revoke'],
    lineBindingRecordSchema
      .pick({ staffId: true, displayName: true, enteredCode: true, status: true })
      .partial(),
  ),
  /** `entityId` is the Staff who holds the Role Grant. */
  entrySchema(
    'role_grant',
    ['role_grant.create', 'role_grant.delete'],
    z.object({ role: roleSchema }),
  ),
  entrySchema('department', ['department.create', 'department.update'], categoryValuesSchema),
  entrySchema(
    'employment_type',
    ['employment_type.create', 'employment_type.update'],
    categoryValuesSchema,
  ),
  z.discriminatedUnion('action', [
    entrySchema(
      'task',
      // An edit that also confirms a draft is one `task.confirm`.
      ['task.create', 'task.update', 'task.confirm', 'task.cancel', 'task.restore', 'task.delete'],
      // Only a deletion tells the creator and the files.
      deletedTaskSchema.partial(),
    ),
    /** What happens to a file happens to its Task, so `entityId` is the Task. */
    entrySchema(
      'task',
      ['attachment.create', 'attachment.delete', 'attachment.restore'],
      attachmentValuesSchema,
    ),
  ]),
]);

export type Change = z.infer<typeof changeSchema>;

/** What the history can be narrowed to. `task` includes the Attachments, which are also a choice alone. */
export const changeFilterSchema = z.enum([...changedTypeSchema.options, 'attachment']);

export type ChangeFilter = z.infer<typeof changeFilterSchema>;

/** From the address: what to narrow the history to, and where the last page ended. */
export const changeQuerySchema = z.object({
  type: changeFilterSchema.optional(),
  /** The Staff who made the change, or the System Owner. */
  actor: z.union([z.literal('owner'), z.coerce.number().int().positive()]).optional(),
  before: z.coerce.number().int().positive().optional(),
});

export type ChangeQuery = z.infer<typeof changeQuerySchema>;

/** For the history of one item, which needs nothing narrowed. */
export const changePageQuerySchema = changeQuerySchema.pick({ before: true });

export type ChangePageQuery = z.infer<typeof changePageQuerySchema>;

/** One page, newest first. */
export const changeListResponseSchema = z.object({
  changes: z.array(changeSchema),
  /** What to send as `before` for the next page. `null` on the last one. */
  nextBefore: z.number().int().positive().nullable(),
});

export type ChangeList = z.infer<typeof changeListResponseSchema>;
