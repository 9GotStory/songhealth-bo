import { z } from 'zod';
import { thaiToday } from '../thai-time';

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

/** The most Tasks that one month of the Schedule shows. */
export const TASKS_PER_MONTH = 500;

export const monthScheduleResponseSchema = z.object({
  /** Every Task with a day in the month, by the day it starts. */
  tasks: z.array(taskSchema),
  /** The month holds more than `TASKS_PER_MONTH`, and the last ones are left out. */
  isCut: z.boolean(),
});

export type MonthSchedule = z.infer<typeof monthScheduleResponseSchema>;

/** One Task on its own page. */
export const taskDetailsSchema = taskSchema.extend({
  /** In UTC. */
  updatedAt: z.iso.datetime(),
});

export type TaskDetails = z.infer<typeof taskDetailsSchema>;

export const taskResponseSchema = z.object({ task: taskDetailsSchema });

/** The values of a Task, as the history keeps them. People are told by id. */
export const taskValuesSchema = taskSchema
  .omit({ id: true, assignees: true, creator: true })
  .extend({ assigneeIds: z.array(z.number().int().positive()) });

export const TASK_TITLE_MAX_LENGTH = 300;
export const TASK_LOCATION_MAX_LENGTH = 200;
export const TASK_DESCRIPTION_MAX_LENGTH = 5000;

/** A longer Task, or one that starts further ahead, has most likely a year typed wrong. */
export const TASK_DAYS_MAX = 31;
export const TASK_YEARS_AHEAD_MAX = 2;

const DAY_MS = 24 * 60 * 60 * 1000;

/** What is wrong with the days of a new Task, by field. A day that has passed is not. */
export function problemsOfDays(
  { startDate, endDate }: Pick<Task, 'startDate' | 'endDate'>,
  today: string,
): { startDate?: 'TOO_FAR_AHEAD'; endDate?: 'BEFORE_START' | 'TOO_LONG' } {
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

/** Only the title, the first day and the status must be given. */
export const newTaskSchema = z
  .object({
    title: z.string().trim().min(1).max(TASK_TITLE_MAX_LENGTH),
    startDate: z.iso.date(),
    /** The day it starts when left out. */
    endDate: z.iso.date().optional(),
    startTime: clockTimeSchema.nullable().default(null),
    endTime: clockTimeSchema.nullable().default(null),
    location: z.string().trim().max(TASK_LOCATION_MAX_LENGTH).default(''),
    description: z.string().trim().max(TASK_DESCRIPTION_MAX_LENGTH).default(''),
    status: taskStatusSchema.exclude(['cancelled']),
    isAllStaff: z.boolean().default(false),
    /** In the order the Task shows them. */
    assigneeIds: z
      .array(z.number().int().positive())
      .max(ASSIGNEES_MAX)
      .refine((ids) => new Set(ids).size === ids.length)
      .default([]),
  })
  .refine(({ isAllStaff, assigneeIds }) => !isAllStaff || assigneeIds.length === 0, {
    path: ['assigneeIds'],
  })
  .transform(({ endDate, ...task }) => ({ ...task, endDate: endDate ?? task.startDate }))
  .superRefine((task, context) => {
    const problems = { ...problemsOfDays(task, thaiToday()), ...problemsOfHours(task) };
    for (const [field, message] of Object.entries(problems)) {
      context.addIssue({ code: 'custom', path: [field], message });
    }
  });

export type NewTask = z.output<typeof newTaskSchema>;

export const newTaskResponseSchema = z.object({ id: z.number().int().positive() });

/** Where confirmed Tasks take place, the most used first. */
export const locationListResponseSchema = z.object({ locations: z.array(z.string().min(1)) });
