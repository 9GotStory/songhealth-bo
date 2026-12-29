// A date is written `2026-12-28` and a month `2026-12`. Neither has a time or a time zone, so both
// compare and sort as plain text.

const inUtc = (date: string) => new Date(`${date}T00:00:00Z`);

export const monthOf = (date: string) => date.slice(0, 7);

export function addDays(date: string, days: number): string {
  const moved = inUtc(date);
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved.toISOString().slice(0, 10);
}

export function addMonths(month: string, months: number): string {
  const moved = inUtc(`${month}-01`);
  moved.setUTCMonth(moved.getUTCMonth() + months);
  return monthOf(moved.toISOString());
}

/** How many days `to` is after `from`. */
export const daysBetween = (from: string, to: string) =>
  (inUtc(to).getTime() - inUtc(from).getTime()) / (24 * 60 * 60 * 1000);

/** Counts from 0, which is Sunday. */
export const weekdayOf = (date: string) => inUtc(date).getUTCDay();

export function datesOf(month: string): string[] {
  const first = `${month}-01`;
  const length = daysBetween(first, `${addMonths(month, 1)}-01`);
  return Array.from({ length }, (_, index) => addDays(first, index));
}
