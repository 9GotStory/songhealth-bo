import type { StaffIdentity, StaffProfile } from '@shared/schemas/staff';
import { thaiToday } from '@shared/thai-time';
import { vi } from 'vitest';
import { monthOf } from '@/lib/calendar-date';

/** Gets the request's JSON body, if it has one. */
type Answer = (body: unknown) => Response | Promise<Response>;

/**
 * Stands in for the Worker. Each key is a method and a path, as in `GET /api/staff/me`. A test can
 * change an answer later through the returned object. A request that no key names fails the test's page.
 */
export function fakeApi(answers: Record<string, Answer>): Record<string, Answer> {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = `${init?.method ?? 'GET'} ${input instanceof Request ? input.url : input}`;
    const answer = answers[request];
    if (!answer) {
      throw new Error(`No fake answer for ${request}`);
    }
    return answer(typeof init?.body === 'string' ? JSON.parse(init.body) : undefined);
  });
  return answers;
}

export const errorAnswer = (status: number, code: string) => () =>
  Response.json({ error: { code, message: 'English words for developers' } }, { status });

export const signInRequired = errorAnswer(401, 'UNAUTHENTICATED');

/** What `fetch` does when the request never reaches the server. */
export const noConnection = () => Promise.reject(new TypeError('Failed to fetch'));

/** A fictional Staff with no Role Grant. */
export const ordinaryStaff: StaffIdentity = {
  id: 2,
  name: 'นางสาวสมมติ ตั้งใจงาน',
  department: 'กลุ่มงานส่งเสริมสุขภาพ',
  position: 'นักวิชาการสาธารณสุขชำนาญการ',
  assignedPositions: [],
  roles: [],
};

export const profileOf = (staff: StaffIdentity): StaffProfile => ({
  ...staff,
  code: 'EX002',
  employmentType: 'ข้าราชการ',
  birthDate: '1985-04-02',
});

/** The answers for someone who is already signed in. */
export const signedInAs = (staff: StaffIdentity): Record<string, Answer> => ({
  'GET /api/auth/session': () => Response.json({ staff }),
  'GET /api/staff/me': () => Response.json({ profile: profileOf(staff) }),
  'GET /api/auth/line/binding': () => Response.json({ binding: { displayName: 'ชื่อใน LINE' } }),
  // The first page. Nothing is on this month.
  [`GET /api/tasks?month=${monthOf(thaiToday())}`]: () =>
    Response.json({ tasks: [], isCut: false }),
  // It asks for birthdays.
  'GET /api/staff/directory': () => Response.json({ staff: [] }),
});
