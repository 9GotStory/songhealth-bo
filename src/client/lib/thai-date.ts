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

/** What the Buddhist Era adds to a year. */
export const ERA_DIFFERENCE = 543;

/** Writes `2026-12-28`, a date without a time zone, as `28 ธันวาคม 2569`. */
export function formatThaiDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  return `${day} ${THAI_MONTHS[(month ?? 1) - 1]} ${(year ?? 0) + ERA_DIFFERENCE}`;
}

/** Writes `04-02`, a month and a day, as `2 เมษายน`. */
export function formatThaiBirthday(birthday: string): string {
  const [month, day] = birthday.split('-').map(Number);
  return `${day} ${THAI_MONTHS[(month ?? 1) - 1]}`;
}

// Thailand has one time zone and no daylight saving time.
const THAI_TIME_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Writes a moment in UTC, as in `2026-12-28T08:25:00.000Z`, as `28 ธันวาคม 2569 เวลา 15:25 น.` */
export function formatThaiMoment(moment: string): string {
  const thaiClock = new Date(Date.parse(moment) + THAI_TIME_OFFSET_MS).toISOString();
  return `${formatThaiDate(thaiClock.slice(0, 10))} เวลา ${thaiClock.slice(11, 16)} น.`;
}
