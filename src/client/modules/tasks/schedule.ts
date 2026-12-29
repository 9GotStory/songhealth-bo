import type { Task } from '@shared/schemas/tasks';
import { datesOf, daysBetween } from '@/lib/calendar-date';

export interface ScheduleDay {
  date: string;
  tasks: Task[];
}

/** Every day of the month with its Tasks, in the order of the Schedule. One of several days is in each. */
export function scheduleOf(month: string, tasks: Task[]): ScheduleDay[] {
  const inOrder = tasks.toSorted(
    (one, other) =>
      // A whole day comes after every time.
      (one.startTime ?? '24:00').localeCompare(other.startTime ?? '24:00') ||
      one.title.localeCompare(other.title, 'th'),
  );
  return datesOf(month).map((date) => ({
    date,
    tasks: inOrder.filter(({ startDate, endDate }) => startDate <= date && date <= endDate),
  }));
}

/** One of several days counts once. */
export const countTasks = (days: ScheduleDay[]) => new Set(days.flatMap(({ tasks }) => tasks)).size;

export const lengthInDays = ({ startDate, endDate }: Task) => daysBetween(startDate, endDate) + 1;
