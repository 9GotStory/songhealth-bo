import { birthDateSchema } from '@shared/schemas/staff';
import { ERA_DIFFERENCE } from '@shared/thai-time';

/** What was typed or chosen. The month counts from 1 and the year is in the Buddhist Era. */
export interface BirthDateParts {
  birthDay: string;
  birthMonth: string;
  birthYear: string;
}

export function birthDateParts(date: string | null): BirthDateParts {
  const [year, month, day] = date?.split('-').map(Number) ?? [];
  return {
    birthDay: day ? String(day) : '',
    birthMonth: month ? String(month) : '',
    birthYear: year ? String(year + ERA_DIFFERENCE) : '',
  };
}

/** Returns `null` when nothing was filled in, or what is wrong and in which part. */
export function readBirthDate(
  parts: BirthDateParts,
): { date: string | null } | { problem: Partial<BirthDateParts> } {
  const [day, month, year] = [parts.birthDay, parts.birthMonth, parts.birthYear].map((part) =>
    part.trim(),
  ) as [string, string, string];
  if (!day && !month && !year) {
    return { date: null };
  }
  if (!/^\d{1,2}$/.test(day)) {
    return { problem: { birthDay: 'กรอกวันที่' } };
  }
  if (!month) {
    return { problem: { birthMonth: 'เลือกเดือน' } };
  }
  if (!/^\d{4}$/.test(year)) {
    return { problem: { birthYear: 'กรอกปี พ.ศ.' } };
  }

  const yearInCommonEra = String(Number(year) - ERA_DIFFERENCE).padStart(4, '0');
  const date = `${yearInCommonEra}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  const monthLength = new Date(Date.UTC(Number(yearInCommonEra), Number(month), 0)).getUTCDate();
  if (Number(day) < 1 || Number(day) > monthLength) {
    return { problem: { birthDay: 'ไม่มีวันที่นี้' } };
  }
  return birthDateSchema.safeParse(date).success
    ? { date }
    : { problem: { birthYear: 'ตรวจปี พ.ศ.' } };
}
