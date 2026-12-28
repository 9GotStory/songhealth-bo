import {
  categoryResponseSchema,
  staffListResponseSchema,
  staffRecordResponseSchema,
  type NewStaff,
} from '@shared/schemas/staff';
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { historyLength, historyOf, withoutHistory } from '../../test/audit';
import { errorCodeOf, get, sendJson, signInAs } from '../../test/client';
import { envWithOverlap } from '../../test/overlap';
import { addStaff } from '../../test/staff';

let adminId = 0;
let admin = '';
let round = 0;

// One open and one closed entry of each list, with names that no other test uses.
let department = 0;
let closedDepartment = 0;
let employmentType = 0;
let closedEmploymentType = 0;
const departmentName = () => `กลุ่มงานสมมติ ${round}`;
const employmentTypeName = () => `ประเภทสมมติ ${round}`;

async function addCategory(list: string, name: string, isActive = true) {
  const response = await sendJson('POST', `/api/staff/${list}`, { name }, { cookie: admin });
  const { id } = categoryResponseSchema.parse(await response.json()).category;
  if (!isActive) {
    await sendJson('PATCH', `/api/staff/${list}/${id}`, { isActive }, { cookie: admin });
  }
  return id;
}

beforeEach(async () => {
  round += 1;
  adminId = await addStaff({ roles: ['admin'] });
  admin = await signInAs(adminId);
  department = await addCategory('departments', departmentName());
  closedDepartment = await addCategory('departments', `ปิดแล้ว ${round}`, false);
  employmentType = await addCategory('employment-types', employmentTypeName());
  closedEmploymentType = await addCategory('employment-types', `ปิดแล้ว ${round}`, false);
});

/** Someone fictional, complete, with a code that no other test uses. */
const someone = (values: Partial<Record<keyof NewStaff, unknown>> = {}) => ({
  code: `NEW-${round}`,
  prefix: 'นางสาว',
  firstName: 'สมมติ',
  lastName: 'ตั้งใจงาน',
  departmentId: department,
  position: 'นักวิชาการสาธารณสุข',
  assignedPositions: [],
  employmentTypeId: employmentType,
  birthDate: '1985-04-02',
  ...values,
});

const add = (body: unknown, cookie = admin) => sendJson('POST', '/api/staff', body, { cookie });

const personIn = async (response: Response) =>
  staffRecordResponseSchema.parse(await response.json()).staff;

async function list() {
  const response = await get('/api/staff', admin);
  expect(response.status).toBe(200);
  return staffListResponseSchema.parse(await response.json()).staff;
}

async function read(id: number) {
  const response = await get(`/api/staff/${id}`, admin);
  expect(response.status).toBe(200);
  return personIn(response);
}

const change = (id: number, body: unknown, options: Parameters<typeof sendJson>[3] = {}) =>
  sendJson('PATCH', `/api/staff/${id}`, body, { cookie: admin, ...options });

describe('adding a Staff', () => {
  it('keeps everything an admin enters, the year of birth included', async () => {
    const response = await add(someone({ code: ` New-${round} `, firstName: ' สมมติ ' }));
    expect(response.status).toBe(201);
    const added = await personIn(response);

    expect(added).toEqual({
      id: expect.any(Number),
      ...someone({ code: `New-${round}` }),
      status: 'active',
      roles: [],
    });
    expect(await read(added.id)).toEqual(added);
  });

  it('needs neither a department nor a birth date', async () => {
    const { id } = await personIn(await add(someone({ departmentId: null, birthDate: null })));
    expect(await read(id)).toMatchObject({ departmentId: null, birthDate: null });
  });

  it('keeps several Assigned Positions with the main one first', async () => {
    const assignedPositions = ['หัวหน้ากลุ่มงาน', 'เลขานุการ', 'กรรมการ'];
    const { id } = await personIn(await add(someone({ assignedPositions })));
    expect((await read(id)).assignedPositions).toEqual(assignedPositions);

    // The person sees them in the same order.
    const profile = await get('/api/staff/me', await signInAs(id));
    expect(await profile.json()).toMatchObject({ profile: { assignedPositions } });
  });

  it('leaves one row of history', async () => {
    const before = await historyLength();
    const values = someone({ assignedPositions: ['เลขานุการ', 'กรรมการ'] });
    const { id } = await personIn(await add(values));

    expect(await historyOf('staff', id)).toEqual([
      {
        actor: adminId,
        action: 'staff.create',
        before: null,
        after: { ...values, status: 'active' },
      },
    ]);
    expect(await historyLength()).toBe((before ?? 0) + 1);
  });

  const totals = async () => ({
    staff: await env.DB.prepare('SELECT count(*) AS total FROM staff').first('total'),
    positions: await env.DB.prepare('SELECT count(*) AS total FROM staff_assigned_positions').first(
      'total',
    ),
    history: await historyLength(),
  });

  it.each<[string, () => Record<string, unknown>, string]>([
    ['a code that is taken', () => ({ code: `TAKEN-${round}` }), 'STAFF_CODE_TAKEN'],
    ['one that differs only in case', () => ({ code: `taken-${round}` }), 'STAFF_CODE_TAKEN'],
    ['a closed department', () => ({ departmentId: closedDepartment }), 'DEPARTMENT_UNAVAILABLE'],
    [
      'a department that does not exist',
      () => ({ departmentId: 999_999 }),
      'DEPARTMENT_UNAVAILABLE',
    ],
    [
      'a closed Employment Type',
      () => ({ employmentTypeId: closedEmploymentType }),
      'EMPLOYMENT_TYPE_UNAVAILABLE',
    ],
    [
      'an Employment Type that does not exist',
      () => ({ employmentTypeId: 999_999 }),
      'EMPLOYMENT_TYPE_UNAVAILABLE',
    ],
  ])('refuses %s, and leaves nothing behind', async (_what, values, code) => {
    await addStaff({ code: `TAKEN-${round}` });
    const before = await totals();

    const response = await add(someone({ assignedPositions: ['เลขานุการ'], ...values() }));
    expect(response.status).toBe(409);
    expect(await errorCodeOf(response)).toBe(code);
    expect(await totals()).toEqual(before);
  });

  it.each<[string, Parameters<typeof someone>[0]]>([
    ['a blank code', { code: '  ' }],
    ['a code longer than 50 characters', { code: 'A'.repeat(51) }],
    ['a prefix that is not in the list', { prefix: 'คุณ' }],
    ['a blank first name', { firstName: ' ' }],
    ['a blank last name', { lastName: '' }],
    ['a blank position', { position: ' ' }],
    ['a position longer than 100 characters', { position: 'ก'.repeat(101) }],
    ['a blank Assigned Position', { assignedPositions: ['เลขานุการ', ' '] }],
    ['the same Assigned Position twice', { assignedPositions: ['เลขานุการ', ' เลขานุการ '] }],
    ['no Employment Type', { employmentTypeId: null }],
    ['a day that does not exist', { birthDate: '1990-02-30' }],
    ['a year of birth in the wrong era', { birthDate: '1447-04-02' }],
    ['a day that has not come yet', { birthDate: '2999-01-01' }],
  ])('refuses %s', async (_what, values) => {
    const before = await totals();
    const response = await add(someone(values));
    expect(response.status).toBe(400);
    expect(await errorCodeOf(response)).toBe('VALIDATION_ERROR');
    expect(await totals()).toEqual(before);
  });

  it('does not happen when its history cannot be written', async () => {
    const before = await totals();
    const response = await withoutHistory(() => add(someone({ assignedPositions: ['เลขานุการ'] })));
    expect(response.status).toBe(500);
    expect(await totals()).toEqual(before);
  });
});

describe('changing a Staff', () => {
  let id = 0;
  let original: ReturnType<typeof someone>;

  beforeEach(async () => {
    original = someone({ assignedPositions: ['หัวหน้ากลุ่มงาน', 'เลขานุการ'] });
    id = (await personIn(await add(original))).id;
  });

  const lastChanges = async () => (await historyOf('staff', id)).slice(1);
  const state = async () => ({ person: await read(id), history: await historyLength() });

  it('saves everything sent together as one row of history', async () => {
    const values = {
      code: `MOVED-${round}`,
      prefix: 'นาง',
      firstName: 'ทดลอง',
      lastName: 'ใจเย็น',
      departmentId: null,
      position: 'นักวิชาการสาธารณสุขชำนาญการ',
      assignedPositions: ['สาธารณสุขอำเภอ'],
      employmentTypeId: await addCategory('employment-types', `ประเภทใหม่ ${round}`),
      birthDate: null,
      status: 'inactive',
    };

    const response = await change(id, values);
    expect(response.status).toBe(200);
    expect(await personIn(response)).toEqual({ id, ...values, roles: [] });
    expect(await read(id)).toEqual({ id, ...values, roles: [] });
    expect(await lastChanges()).toEqual([
      {
        actor: adminId,
        action: 'staff.update',
        before: { ...original, status: 'active' },
        after: values,
      },
    ]);
  });

  it('leaves alone what is not sent', async () => {
    await change(id, { position: 'เจ้าพนักงานสาธารณสุข' });
    expect(await read(id)).toEqual({
      id,
      ...original,
      position: 'เจ้าพนักงานสาธารณสุข',
      status: 'active',
      roles: [],
    });
  });

  it.each([
    ['another main one', ['เลขานุการ', 'หัวหน้ากลุ่มงาน']],
    ['one more', ['หัวหน้ากลุ่มงาน', 'กรรมการ', 'เลขานุการ']],
    ['one instead of another', ['กรรมการ', 'เลขานุการ']],
    ['none', []],
  ])('gives the Assigned Positions %s', async (_what, assignedPositions) => {
    await change(id, { assignedPositions });
    expect((await read(id)).assignedPositions).toEqual(assignedPositions);
    expect(await lastChanges()).toMatchObject([
      { before: { assignedPositions: original.assignedPositions }, after: { assignedPositions } },
    ]);
  });

  it('touches nobody else', async () => {
    const other = await personIn(
      await add(someone({ code: `OTHER-${round}`, assignedPositions: ['เลขานุการ'] })),
    );
    await change(id, { lastName: 'เปลี่ยนแล้ว', assignedPositions: [], status: 'inactive' });
    expect(await read(other.id)).toEqual(other);
  });

  it('accepts the same code written in another case', async () => {
    const code = `new-${round}`;
    expect(await personIn(await change(id, { code }))).toMatchObject({ code });
    expect((await read(id)).code).toBe(code);
  });

  it('leaves no history when nothing is different', async () => {
    const before = await state();
    const response = await change(id, original);
    expect(response.status).toBe(200);
    expect(await personIn(response)).toEqual(before.person);
    expect(await state()).toEqual(before);
  });

  it('keeps someone in a category that has closed since, whatever else changes', async () => {
    for (const path of [`departments/${department}`, `employment-types/${employmentType}`]) {
      await sendJson('PATCH', `/api/staff/${path}`, { isActive: false }, { cookie: admin });
    }
    const response = await change(id, { position: 'เจ้าพนักงานสาธารณสุข' });
    expect(response.status).toBe(200);
    expect(await read(id)).toMatchObject({
      departmentId: department,
      employmentTypeId: employmentType,
      position: 'เจ้าพนักงานสาธารณสุข',
    });
  });

  it('ends the sessions of someone who no longer works here, from their next request', async () => {
    const cookie = await signInAs(id);
    expect((await get('/api/auth/session', cookie)).status).toBe(200);

    expect((await change(id, { status: 'inactive' })).status).toBe(200);

    const refused = await get('/api/auth/session', cookie);
    expect(refused.status).toBe(401);
    expect(await errorCodeOf(refused)).toBe('UNAUTHENTICATED');
  });

  it('lets someone who came back sign in again, but does not revive the old session', async () => {
    const old = await signInAs(id);
    await change(id, { status: 'inactive' });

    expect(await personIn(await change(id, { status: 'active' }))).toMatchObject({
      status: 'active',
    });

    expect((await get('/api/auth/session', old)).status).toBe(401);
    expect((await get('/api/auth/session', await signInAs(id))).status).toBe(200);
    expect(await lastChanges()).toMatchObject([
      { before: { status: 'active' }, after: { status: 'inactive' } },
      { before: { status: 'inactive' }, after: { status: 'active' } },
    ]);
  });

  it.each<[string, () => Record<string, unknown>, number, string]>([
    ['the code of someone else', () => ({ code: `taken-${round}` }), 409, 'STAFF_CODE_TAKEN'],
    [
      'a closed department',
      () => ({ departmentId: closedDepartment }),
      409,
      'DEPARTMENT_UNAVAILABLE',
    ],
    [
      'a closed Employment Type',
      () => ({ employmentTypeId: closedEmploymentType }),
      409,
      'EMPLOYMENT_TYPE_UNAVAILABLE',
    ],
    ['a blank name', () => ({ firstName: ' ' }), 400, 'VALIDATION_ERROR'],
    ['an unknown status', () => ({ status: 'retired' }), 400, 'VALIDATION_ERROR'],
  ])('refuses %s, and changes nothing', async (_what, values, status, code) => {
    await addStaff({ code: `TAKEN-${round}` });
    const before = await state();

    const response = await change(id, { assignedPositions: ['กรรมการ'], ...values() });
    expect(response.status).toBe(status);
    expect(await errorCodeOf(response)).toBe(code);
    expect(await state()).toEqual(before);
  });

  it('changes nothing when its history cannot be written', async () => {
    const before = await state();
    const everything = { assignedPositions: ['กรรมการ'], position: 'อื่น', status: 'inactive' };
    expect((await withoutHistory(() => change(id, everything))).status).toBe(500);
    expect(await state()).toEqual(before);
  });

  it.each<[string, () => Record<string, unknown>]>([
    ['changes a detail', () => ({ lastName: 'แทรก' })],
    ['changes the case of the code', () => ({ code: `new-${round}` })],
    ['clears the birth date', () => ({ birthDate: null })],
    [
      'changes only the Assigned Positions',
      () => ({ assignedPositions: ['เลขานุการ', 'หัวหน้ากลุ่มงาน'] }),
    ],
    ['takes away every Assigned Position', () => ({ assignedPositions: [] })],
  ])('is refused when it overlaps with one that %s', async (_what, values) => {
    let afterOverlap: unknown;
    const bindings = envWithOverlap(async () => {
      expect((await change(id, values())).status).toBe(200);
      afterOverlap = await state();
    });

    const response = await change(id, { assignedPositions: ['กรรมการ'] }, { bindings });
    expect(response.status).toBe(409);
    expect(await errorCodeOf(response)).toBe('CHANGED_MEANWHILE');
    expect(await state()).toEqual(afterOverlap);
  });
});

describe('the list', () => {
  it('holds everyone an admin manages, those who left after those who work here', async () => {
    const left = await addStaff({ code: `A-${round}`, status: 'inactive' });
    const { id } = await personIn(
      await add(someone({ code: `B-${round}`, assignedPositions: ['หัวหน้ากลุ่มงาน'] })),
    );
    const people = await list();

    expect(people.find((person) => person.id === id)).toEqual({
      id,
      code: `B-${round}`,
      name: 'นางสาวสมมติ ตั้งใจงาน',
      departmentId: department,
      department: departmentName(),
      position: 'นักวิชาการสาธารณสุข',
      assignedPositions: ['หัวหน้ากลุ่มงาน'],
      roles: [],
      status: 'active',
    });
    expect(people.find((person) => person.id === adminId)).toMatchObject({ roles: ['admin'] });
    expect(people.find((person) => person.id === left)).toMatchObject({
      departmentId: null,
      department: null,
      status: 'inactive',
    });
    const statuses = people.map(({ status }) => status);
    expect(statuses).toEqual(statuses.toSorted());
  });

  it('holds 500 people at most, and nobody who works here gives way to someone who left', async () => {
    await env.DB.prepare(
      `WITH RECURSIVE numbers(value) AS
         (SELECT 1 UNION ALL SELECT value + 1 FROM numbers WHERE value < 500)
       INSERT INTO staff (staff_code, prefix, first_name, last_name, position, employment_type_id, status)
       SELECT 'A-LEFT-' || value, 'นาย', 'จำลอง', 'ย้ายแล้ว', 'นักวิชาการสาธารณสุข', ?1, 'inactive' FROM numbers`,
    )
      .bind(employmentType)
      .run();
    const { id } = await personIn(await add(someone({ code: `Z-${round}` })));

    const people = await list();
    expect(people).toHaveLength(500);
    expect(people.map((person) => person.id)).toContain(id);
  });
});

it.each([
  ['someone without a Role Grant', []],
  ['a schedule manager', ['schedule_manager']],
])('is closed to %s', async (_who, roles) => {
  const cookie = await signInAs(await addStaff({ roles }));
  const history = await historyLength();

  // An invalid body and an unknown person are refused for the same reason, so nobody learns more.
  for (const response of [
    await get('/api/staff', cookie),
    await get(`/api/staff/${adminId}`, cookie),
    await get('/api/staff/999999', cookie),
    await add(someone(), cookie),
    await add({}, cookie),
    await change(adminId, { status: 'inactive' }, { cookie }),
    await change(adminId, { status: 'nonsense' }, { cookie }),
  ]) {
    expect(response.status).toBe(403);
    expect(await errorCodeOf(response)).toBe('FORBIDDEN');
  }
  expect(await historyLength()).toBe(history);
});

it('says so when there is no such person', async () => {
  for (const response of [
    await get('/api/staff/999999', admin),
    await change(999_999, { lastName: 'ใครก็ได้' }),
  ]) {
    expect(response.status).toBe(404);
    expect(await errorCodeOf(response)).toBe('STAFF_NOT_FOUND');
  }
});
