import { z } from 'zod';
import { monthSchema, taskSchema } from './tasks';

/** The most months that one request may ask for. */
const PUBLIC_MONTHS_MAX = 12;

/** The most Tasks that one answer holds. */
export const PUBLIC_TASKS_MAX = 2000;

const monthNumber = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5));

/** From the address: the first and the last month to read. */
export const publicTasksQuerySchema = z
  .object({ from: monthSchema, to: monthSchema })
  .superRefine(({ from, to }, context) => {
    const months = monthNumber(to) - monthNumber(from) + 1;
    if (months < 1) {
      context.addIssue({ code: 'custom', path: ['to'], message: 'BEFORE_FROM' });
    } else if (months > PUBLIC_MONTHS_MAX) {
      context.addIssue({ code: 'custom', path: ['to'], message: 'TOO_MANY_MONTHS' });
    }
  });

export type PublicMonths = z.infer<typeof publicTasksQuerySchema>;

/** One Confirmed Task in the Public View. `docs/public-api.md` tells other systems what each field means. */
export const publicTaskSchema = taskSchema
  .pick({ title: true, startDate: true, endDate: true, startTime: true, endTime: true })
  .extend({
    /** Random, and the same in every answer. */
    id: z.string().min(1),
    /** `null` when not given. */
    location: z.string().min(1).nullable(),
  });

export type PublicTask = z.infer<typeof publicTaskSchema>;

export const publicTasksResponseSchema = z.object({
  /** Every Confirmed Task with a day in the months, by the day it starts. */
  tasks: z.array(publicTaskSchema),
  /** The months hold more than `PUBLIC_TASKS_MAX`, and the last ones are left out. */
  isCut: z.boolean(),
});

export type PublicTasks = z.infer<typeof publicTasksResponseSchema>;
