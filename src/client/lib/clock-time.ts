/**
 * Reads a time of day in 24 hours however it was typed: `930`, `0930`, `9:30`, `9.30` or `9`.
 * Returns `09:30`, or nothing when it is no such time.
 */
export function readClockTime(typed: string): string | undefined {
  const [, hour, minute = '00'] = /^(\d{1,2})(?:[:.]?(\d{2}))?$/.exec(typed.trim()) ?? [];
  return hour && Number(hour) < 24 && Number(minute) < 60
    ? `${hour.padStart(2, '0')}:${minute}`
    : undefined;
}
