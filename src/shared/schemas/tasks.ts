import { z } from 'zod';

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
