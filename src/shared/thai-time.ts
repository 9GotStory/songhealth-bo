// Thailand has one time zone and no daylight saving time.
const OFFSET_MS = 7 * 60 * 60 * 1000;

/** What a clock in Thailand shows at this moment, as in `2026-12-28T15:25`. */
export const thaiClock = (moment: number): string =>
  new Date(moment + OFFSET_MS).toISOString().slice(0, 16);
