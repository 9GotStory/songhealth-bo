import { staffDirectoryResponseSchema, staffProfileResponseSchema } from '@shared/schemas/staff';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { get, signInAs } from '../../test/client';
import { addStaff } from '../../test/staff';

describe('my profile', () => {
  it('shows a person everything the system keeps about them', async () => {
    const staffId = await addStaff({
      code: 'EX900',
      firstName: 'ตัวอย่าง',
      department: 'กลุ่มงานควบคุมโรค',
      birthDate: '1985-04-02',
      assignedPositions: ['เลขานุการ', 'หัวหน้ากลุ่มงาน'],
      roles: ['schedule_manager', 'admin'],
    });
    await addStaff({ firstName: 'คนอื่น' });

    const response = await get('/api/staff/me', await signInAs(staffId));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({
      profile: {
        id: staffId,
        code: 'EX900',
        name: 'นายตัวอย่าง ทดสอบ',
        department: 'กลุ่มงานควบคุมโรค',
        position: 'นักวิชาการสาธารณสุข',
        assignedPositions: ['เลขานุการ', 'หัวหน้ากลุ่มงาน'],
        employmentType: 'ข้าราชการ',
        birthDate: '1985-04-02',
        roles: ['admin', 'schedule_manager'],
      },
    });
    expect(staffProfileResponseSchema.safeParse(body).success).toBe(true);
  });

  it('describes a person with only the details everyone must have', async () => {
    const response = await get('/api/staff/me', await signInAs(await addStaff()));
    const { profile } = staffProfileResponseSchema.parse(await response.json());
    expect(profile).toMatchObject({
      department: null,
      assignedPositions: [],
      birthDate: null,
      roles: [],
    });
  });

  it('reads the details again on every request', async () => {
    const staffId = await addStaff();
    const cookie = await signInAs(staffId);
    await env.DB.prepare("UPDATE staff SET birth_date = '1990-02-28' WHERE id = ?1")
      .bind(staffId)
      .run();

    const response = await get('/api/staff/me', cookie);
    const { profile } = staffProfileResponseSchema.parse(await response.json());
    expect(profile.birthDate).toBe('1990-02-28');
  });
});

describe('the Staff Directory', () => {
  async function readBy(cookie: string) {
    const response = await get('/api/staff/directory', cookie);
    expect(response.status).toBe(200);
    return response.text();
  }

  it('tells anyone signed in where a colleague works, and never the year they were born', async () => {
    const colleague = await addStaff({
      code: 'SECRET-CODE',
      firstName: 'เพื่อนร่วมงาน',
      department: 'กลุ่มงานควบคุมโรค',
      birthDate: '1985-04-02',
      assignedPositions: ['หัวหน้ากลุ่มงาน', 'เลขานุการ'],
      roles: ['admin'],
    });
    await env.DB.prepare(
      `INSERT INTO line_bindings (staff_id, entered_staff_code, line_user_id, status, request_id)
       VALUES (?1, 'SECRET-CODE', 'secret-line-user', 'approved', 'directory-binding')`,
    )
      .bind(colleague)
      .run();

    const text = await readBy(await signInAs(await addStaff()));
    const { staff } = staffDirectoryResponseSchema.parse(JSON.parse(text));

    // The raw answer, so a field that nobody allowed fails here even when the schema drops it.
    const raw = (JSON.parse(text) as { staff: { id: number }[] }).staff;
    expect(raw.find(({ id }) => id === colleague)).toEqual({
      id: colleague,
      name: 'นายเพื่อนร่วมงาน ทดสอบ',
      departmentId: expect.any(Number),
      department: 'กลุ่มงานควบคุมโรค',
      position: 'นักวิชาการสาธารณสุข',
      assignedPositions: ['หัวหน้ากลุ่มงาน', 'เลขานุการ'],
      birthday: '04-02',
    });
    expect(staff).toEqual(raw);
    expect(text).not.toMatch(/1985|SECRET-CODE|secret-line-user/);
  });

  const directory = async () =>
    staffDirectoryResponseSchema.parse(JSON.parse(await readBy(await signInAs(await addStaff()))))
      .staff;

  it('leaves out who no longer works here', async () => {
    const working = await addStaff();
    const left = await addStaff({ status: 'inactive' });

    const ids = (await directory()).map(({ id }) => id);
    expect(ids).toContain(working);
    expect(ids).not.toContain(left);
  });

  it('starts with who belongs to no department, then follows the order an admin gave them', async () => {
    const add = (code: string, department?: string) => addStaff({ code, department });
    const second = [await add('ORDER-1', 'ลำดับสอง'), await add('ORDER-4', 'ลำดับสอง')];
    const first = [await add('ORDER-3', 'ลำดับหนึ่ง'), await add('ORDER-2', 'ลำดับหนึ่ง')];
    const head = await add('ORDER-5');
    await env.DB.prepare(
      `UPDATE departments SET sort_order = CASE name WHEN 'ลำดับหนึ่ง' THEN 101 ELSE 102 END
        WHERE name IN ('ลำดับหนึ่ง', 'ลำดับสอง')`,
    ).run();

    const mine = new Set([...second, ...first, head]);
    const ids = (await directory()).map(({ id }) => id).filter((id) => mine.has(id));
    expect(ids).toEqual([head, ...first.toReversed(), ...second]);
  });

  it('describes who has no department, Assigned Position or birth date', async () => {
    const staffId = await addStaff();
    expect((await directory()).find(({ id }) => id === staffId)).toMatchObject({
      departmentId: null,
      department: null,
      assignedPositions: [],
      birthday: null,
    });
  });

  it('holds 500 people at most', async () => {
    await addStaff();
    await env.DB.prepare(
      `WITH RECURSIVE numbers(value) AS
         (SELECT 1 UNION ALL SELECT value + 1 FROM numbers WHERE value < 500)
       INSERT INTO staff (staff_code, prefix, first_name, last_name, position, employment_type_id)
       SELECT 'MANY-' || value, 'นาย', 'จำลอง', 'หลายคน', 'นักวิชาการสาธารณสุข',
              (SELECT id FROM employment_types LIMIT 1) FROM numbers`,
    ).run();

    expect(await directory()).toHaveLength(500);
  });
});
