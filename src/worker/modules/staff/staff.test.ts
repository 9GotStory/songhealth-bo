import { staffProfileResponseSchema } from '@shared/schemas/staff';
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
