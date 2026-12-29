import { monthOf, weekdayOf } from './calendar-date';

export const THAI_MONTHS = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
] as const;

const THAI_MONTHS_SHORT = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
] as const;

/** Sunday first, as calendars in Thailand are printed. */
export const THAI_WEEKDAYS = [
  { name: 'อาทิตย์', short: 'อา.' },
  { name: 'จันทร์', short: 'จ.' },
  { name: 'อังคาร', short: 'อ.' },
  { name: 'พุธ', short: 'พ.' },
  { name: 'พฤหัสบดี', short: 'พฤ.' },
  { name: 'ศุกร์', short: 'ศ.' },
  { name: 'เสาร์', short: 'ส.' },
] as const;

/** What the Buddhist Era adds to a year. */
export const ERA_DIFFERENCE = 543;

/** Writes `2026-12-28`, a date without a time zone, as `28 ธันวาคม 2569`. */
export function formatThaiDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  return `${day} ${THAI_MONTHS[(month ?? 1) - 1]} ${(year ?? 0) + ERA_DIFFERENCE}`;
}

/** Writes `2026-12-28` as `จันทร์ 28 ธันวาคม 2569`. */
export const formatThaiDay = (date: string) =>
  `${THAI_WEEKDAYS[weekdayOf(date)]?.name} ${formatThaiDate(date)}`;

/** Writes `2026-12`, a month, as `ธันวาคม 2569`. */
export function formatThaiMonth(month: string): string {
  const [year, number] = month.split('-').map(Number);
  return `${THAI_MONTHS[(number ?? 1) - 1]} ${(year ?? 0) + ERA_DIFFERENCE}`;
}

/** Writes two dates where there is little room, as `15 ถึง 17 ธ.ค.` or `30 ธ.ค. ถึง 2 ม.ค.` */
export function formatThaiShortRange(from: string, to: string): string {
  const [, fromMonth, fromDay] = from.split('-').map(Number);
  const [, toMonth, toDay] = to.split('-').map(Number);
  const start =
    monthOf(from) === monthOf(to)
      ? fromDay
      : `${fromDay} ${THAI_MONTHS_SHORT[(fromMonth ?? 1) - 1]}`;
  return `${start} ถึง ${toDay} ${THAI_MONTHS_SHORT[(toMonth ?? 1) - 1]}`;
}

/** Writes `04-02`, a month and a day, as `2 เมษายน`. */
export function formatThaiBirthday(birthday: string): string {
  const [month, day] = birthday.split('-').map(Number);
  return `${day} ${THAI_MONTHS[(month ?? 1) - 1]}`;
}

// Thailand has one time zone and no daylight saving time.
const THAI_TIME_OFFSET_MS = 7 * 60 * 60 * 1000;

const onThaiClock = (time: number) => new Date(time + THAI_TIME_OFFSET_MS).toISOString();

/** The date in Thailand now, as `2026-12-28`, whatever time zone the device is set to. */
export const thaiToday = () => onThaiClock(Date.now()).slice(0, 10);

/** Writes a moment in UTC, as in `2026-12-28T08:25:00.000Z`, as `28 ธันวาคม 2569 เวลา 15:25 น.` */
export function formatThaiMoment(moment: string): string {
  const thaiClock = onThaiClock(Date.parse(moment));
  return `${formatThaiDate(thaiClock.slice(0, 10))} เวลา ${thaiClock.slice(11, 16)} น.`;
}
