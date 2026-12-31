import { z } from 'zod';
import { thaiToday } from '../thai-time';
import { attachmentSchema, removedAttachmentSchema } from './attachments';

export const taskStatusSchema = z.enum(['draft', 'confirmed', 'cancelled']);

export type TaskStatus = z.infer<typeof taskStatusSchema>;

/** A month of the Schedule, as in `2026-12`. */
export const monthSchema = z.string().regex(/^[12]\d{3}-(0[1-9]|1[0-2])$/);

/** From the address: which month of the Schedule to read. */
export const monthQuerySchema = z.object({ month: monthSchema });

/** Someone a Task names, who may no longer work here. */
const taskPersonSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
});

const clockTimeSchema = z.iso.time({ precision: -1 });

/** One Task as every Staff who may see it sees it. */
export const taskSchema = z.object({
  id: z.number().int().positive(),
  title: z.string().min(1),
  /** Thai dates. A Task of one day ends on the day it starts. */
  startDate: z.iso.date(),
  endDate: z.iso.date(),
  /** Thai time, as in `09:30`, the same on every day of the Task. `null` for the whole day. */
  startTime: clockTimeSchema.nullable(),
  endTime: clockTimeSchema.nullable(),
  /** Empty when not given, and so is the description. */
  location: z.string(),
  description: z.string(),
  status: taskStatusSchema,
  /** An All-Staff Task names no Assignee. */
  isAllStaff: z.boolean(),
  /** In the order they were given. */
  assignees: z.array(taskPersonSchema),
  /** `null` for an Imported Task. */
  creator: taskPersonSchema.nullable(),
});

export type Task = z.infer<typeof taskSchema>;

/** One Task in the Schedule. */
export const scheduledTaskSchema = taskSchema.extend({
  /** How many files it has. */
  attachmentCount: z.number().int().nonnegative(),
});

export type ScheduledTask = z.infer<typeof scheduledTaskSchema>;

/** The most Tasks that one month of the Schedule shows. */
export const TASKS_PER_MONTH = 500;

export const monthScheduleResponseSchema = z.object({
  /** Every Task with a day in the month, by the day it starts. */
  tasks: z.array(scheduledTaskSchema),
  /** The month holds more than `TASKS_PER_MONTH`, and the last ones are left out. */
  isCut: z.boolean(),
});

export type MonthSchedule = z.infer<typeof monthScheduleResponseSchema>;

/** What can be done with one Task. */
export const taskActionSchema = z.enum([
  'edit',
  'confirm',
  'cancel',
  'restore',
  'delete',
  /** To add an Attachment. */
  'attach',
]);

export type TaskAction = z.infer<typeof taskActionSchema>;

export type StatusAction = Exclude<TaskAction, 'edit' | 'delete' | 'attach'>;

/** The status that each action leads to. */
export const STATUS_AFTER = {
  confirm: 'confirmed',
  cancel: 'cancelled',
  restore: 'confirmed',
} as const satisfies Record<StatusAction, TaskStatus>;

/** One Task on its own page. */
export const taskDetailsSchema = taskSchema.extend({
  assignees: z.array(
    taskPersonSchema.extend({
      /** Whether they still work here. */
      isActive: z.boolean(),
    }),
  ),
  /** In the order they were attached. */
  attachments: z.array(attachmentSchema),
  /** Those that the one who asks may bring back now, the last one taken out first. */
  removedAttachments: z.array(removedAttachmentSchema),
  /**
   * In UTC. It is also the version of the Task: no two of its changes have the same one. What
   * happens to its Attachments is none of them.
   */
  updatedAt: z.iso.datetime(),
  /** What the one who asks may do with it as it is now. */
  actions: z.array(taskActionSchema),
});

export type TaskDetails = z.infer<typeof taskDetailsSchema>;

export const taskResponseSchema = z.object({ task: taskDetailsSchema });

/** The values of a Task, as the history keeps them. People are told by id. */
export const taskValuesSchema = taskSchema
  .omit({ id: true, assignees: true, creator: true })
  .extend({ assigneeIds: z.array(z.number().int().positive()) });

export type TaskValues = z.infer<typeof taskValuesSchema>;

/** What the history keeps of a Task that is gone. Nothing else can change the creator, or take every file. */
export const deletedTaskSchema = taskValuesSchema.extend({
  /** `null` for an Imported Task. */
  creatorId: z.number().int().positive().nullable(),
  /** The names of its Attachments. The files went to the trash with it. */
  fileNames: z.array(z.string().min(1)),
});

export const TASK_TITLE_MAX_LENGTH = 300;
export const TASK_LOCATION_MAX_LENGTH = 200;
export const TASK_DESCRIPTION_MAX_LENGTH = 5000;

/** A longer Task, or one that starts further ahead, has most likely a year typed wrong. */
export const TASK_DAYS_MAX = 31;
export const TASK_YEARS_AHEAD_MAX = 2;

const DAY_MS = 24 * 60 * 60 * 1000;

type Days = Pick<Task, 'startDate' | 'endDate'>;

export interface DayProblems {
  startDate?: 'TOO_FAR_AHEAD';
  endDate?: 'BEFORE_START' | 'TOO_LONG';
}

/**
 * What is wrong with the days of a Task, by field. A day that has passed is not, and neither are the
 * days that the Task already has: an Imported Task may be longer than a new one.
 */
export function problemsOfDays(
  { startDate, endDate }: Days,
  today: string,
  current?: Days,
): DayProblems {
  if (startDate === current?.startDate && endDate === current.endDate) {
    return {};
  }
  // Dates compare as text, so it does not matter that 29 February is missing in the year it leads to.
  const lastStart = `${Number(today.slice(0, 4)) + TASK_YEARS_AHEAD_MAX}${today.slice(4)}`;
  const days = (Date.parse(endDate) - Date.parse(startDate)) / DAY_MS + 1;
  return {
    ...(startDate > lastStart && { startDate: 'TOO_FAR_AHEAD' }),
    ...(days < 1 && { endDate: 'BEFORE_START' }),
    ...(days > TASK_DAYS_MAX && { endDate: 'TOO_LONG' }),
  };
}

/** What is wrong with the hours of a Task, by field. */
export function problemsOfHours({ startTime, endTime }: Pick<Task, 'startTime' | 'endTime'>): {
  startTime?: 'MISSING';
  endTime?: 'NOT_AFTER_START';
} {
  if (endTime === null) {
    return {};
  }
  if (startTime === null) {
    return { startTime: 'MISSING' };
  }
  return endTime > startTime ? {} : { endTime: 'NOT_AFTER_START' };
}

/** Far more than work here. It bounds what one request can write. */
const ASSIGNEES_MAX = 500;

/** What the form of a Task sends. */
const taskInputFields = {
  title: z.string().trim().min(1).max(TASK_TITLE_MAX_LENGTH),
  startDate: z.iso.date(),
  endDate: z.iso.date(),
  startTime: clockTimeSchema.nullable(),
  endTime: clockTimeSchema.nullable(),
  location: z.string().trim().max(TASK_LOCATION_MAX_LENGTH),
  description: z.string().trim().max(TASK_DESCRIPTION_MAX_LENGTH),
  /** Cancelling is a change of its own. */
  status: taskStatusSchema.exclude(['cancelled']),
  isAllStaff: z.boolean(),
  /** In the order the Task shows them. */
  assigneeIds: z
    .array(z.number().int().positive())
    .max(ASSIGNEES_MAX)
    .refine((ids) => new Set(ids).size === ids.length),
};

/** Refuses what no field is wrong with alone. The days have a rule that needs more than this. */
function checkTogether(
  task: Pick<TaskValues, 'startTime' | 'endTime' | 'isAllStaff' | 'assigneeIds'>,
  context: z.RefinementCtx,
  dayProblems: DayProblems = {},
) {
  const problems = {
    ...dayProblems,
    ...problemsOfHours(task),
    ...(task.isAllStaff && task.assigneeIds.length > 0 && { assigneeIds: 'NOT_WITH_ALL_STAFF' }),
  };
  for (const [field, message] of Object.entries(problems)) {
    context.addIssue({ code: 'custom', path: [field], message });
  }
}

/** Only the title, the first day and the status must be given. */
export const newTaskSchema = z
  .object({
    ...taskInputFields,
    /** The day it starts when left out. */
    endDate: taskInputFields.endDate.optional(),
    startTime: taskInputFields.startTime.default(null),
    endTime: taskInputFields.endTime.default(null),
    location: taskInputFields.location.default(''),
    description: taskInputFields.description.default(''),
    isAllStaff: taskInputFields.isAllStaff.default(false),
    assigneeIds: taskInputFields.assigneeIds.default([]),
  })
  .transform(({ endDate, ...task }) => ({ ...task, endDate: endDate ?? task.startDate }))
  .superRefine((task, context) => checkTogether(task, context, problemsOfDays(task, thaiToday())));

export type NewTask = z.output<typeof newTaskSchema>;

/** The `updatedAt` of the Task that the person had before them. */
const seenVersion = { updatedAt: z.iso.datetime() };

/** From the address: the Task to delete as the person saw it. Its version does not tell of its files. */
export const taskDeletionQuerySchema = z.object({
  ...seenVersion,
  /** How many files they were told would go to the trash with it. */
  fileCount: z.coerce.number().int().nonnegative().default(0),
});

export type TaskDeletion = z.output<typeof taskDeletionQuerySchema>;

/**
 * Every field again, so that none is emptied by being forgotten. What is wrong with the days depends on
 * those that the Task has, so it is found once the Task is read.
 */
export const taskEditSchema = z
  .object({ ...taskInputFields, ...seenVersion })
  .superRefine((task, context) => checkTogether(task, context));

export type TaskEdit = z.output<typeof taskEditSchema>;

/** Confirms, cancels or restores a Task. */
export const taskStatusChangeSchema = z.object({ status: taskStatusSchema, ...seenVersion });

export type TaskStatusChange = z.infer<typeof taskStatusChangeSchema>;

export const newTaskResponseSchema = z.object({ id: z.number().int().positive() });

/** Where confirmed Tasks take place, the most used first. */
export const locationListResponseSchema = z.object({ locations: z.array(z.string().min(1)) });
