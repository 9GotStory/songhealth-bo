import type { StaffDirectoryEntry } from '@shared/schemas/staff';
import type { ScheduledTask, Task, TaskStatus } from '@shared/schemas/tasks';
import { datesOf, daysBetween } from '@/lib/calendar-date';
import { matchesSearch } from '@/lib/search';

/** What the Schedule shows: everything, no birthdays, My Tasks, or those that the viewer created. */
export type ScheduleView = '' | 'tasks' | 'mine' | 'created';

/** Each is empty while it narrows nothing. */
export interface ScheduleFilters {
  search: string;
  view: ScheduleView;
  status: TaskStatus | '';
}

export interface ScheduleDay {
  date: string;
  tasks: ScheduledTask[];
  /** Whose birthday it is. */
  birthdays: StaffDirectoryEntry[];
}

/** The Tasks that every filter lets through. */
export function findTasks(
  tasks: ScheduledTask[],
  { search, view, status }: ScheduleFilters,
  viewerId: number,
): ScheduledTask[] {
  return tasks.filter((task) => {
    const { title, location, description, assignees } = task;
    return (
      (status === '' || task.status === status) &&
      (view !== 'mine' || task.isAllStaff || assignees.some(({ id }) => id === viewerId)) &&
      (view !== 'created' || task.creator?.id === viewerId) &&
      matchesSearch(search, [title, location, description, ...assignees.map(({ name }) => name)])
    );
  });
}

/** A birthday is no Task and has no status, so both filters leave it out. */
export const showsBirthdays = ({ view, status }: ScheduleFilters) => view === '' && status === '';

/** The Staff whose birthday every filter lets through. */
export const findBirthdays = (staff: StaffDirectoryEntry[], filters: ScheduleFilters) =>
  showsBirthdays(filters)
    ? staff.filter(({ name, birthday }) => birthday && matchesSearch(filters.search, [name]))
    : [];

/**
 * Every day of the month with its Tasks, in the order of the Schedule, and its birthdays. A Task of
 * several days is in each.
 */
export function scheduleOf(
  month: string,
  tasks: ScheduledTask[],
  staff: StaffDirectoryEntry[],
): ScheduleDay[] {
  const inOrder = tasks.toSorted(
    (one, other) =>
      // A whole day comes after every time.
      (one.startTime ?? '24:00').localeCompare(other.startTime ?? '24:00') ||
      one.title.localeCompare(other.title, 'th'),
  );
  const dates = datesOf(month);
  return dates.map((date) => ({
    date,
    tasks: inOrder.filter(({ startDate, endDate }) => startDate <= date && date <= endDate),
    birthdays: staff.filter(({ birthday }) => birthday && dateOfBirthday(birthday, dates) === date),
  }));
}

/** Where a birthday, as in `04-02`, falls among the dates of a month. */
function dateOfBirthday(birthday: string, dates: string[]) {
  const fallsOn = (day: string) => dates.find((date) => date.endsWith(day));
  // 29 February falls on the 28th in a year that has none.
  return fallsOn(birthday) ?? (birthday === '02-29' ? fallsOn('02-28') : undefined);
}

export const isFree = ({ tasks, birthdays }: ScheduleDay) => tasks.length + birthdays.length === 0;

/** What the days hold, in words. A Task of several days counts once. */
export function countOf(days: ScheduleDay[]): string {
  const tasks = new Set(days.flatMap((day) => day.tasks)).size;
  const birthdays = days.flatMap((day) => day.birthdays).length;
  return `${tasks} งาน${birthdays > 0 ? ` และวันเกิด ${birthdays} คน` : ''}`;
}

export const lengthInDays = ({ startDate, endDate }: Task) => daysBetween(startDate, endDate) + 1;
