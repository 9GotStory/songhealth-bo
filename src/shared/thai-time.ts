// Thailand has one time zone and no daylight saving time.
const THAI_TIME_OFFSET_MS = 7 * 60 * 60 * 1000;

/** What the Buddhist Era adds to a year. */
export const ERA_DIFFERENCE = 543;

/** What a clock in Thailand shows at this moment, written as `2026-12-28T15:25:00.000Z` for 15:25. */
export const onThaiClock = (time: number) => new Date(time + THAI_TIME_OFFSET_MS).toISOString();

/** The date in Thailand now, as `2026-12-28`, whatever time zone the device is set to. */
export const thaiToday = () => onThaiClock(Date.now()).slice(0, 10);
