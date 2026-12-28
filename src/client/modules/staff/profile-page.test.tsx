import type { StaffProfile } from '@shared/schemas/staff';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { errorAnswer, fakeApi, noConnection, ordinaryStaff, profileOf } from '@/test/api';
import { renderWithProviders } from '@/test/render';
import { ProfilePage } from './profile-page';

afterEach(() => {
  vi.restoreAllMocks();
});

const answerWith = (profile: StaffProfile) => () => Response.json({ profile });

/** The values that stand beside one name on the page. */
async function valuesOf(term: string) {
  const row = (await screen.findByText(term, { selector: 'dt' })).parentElement;
  return within(row ?? document.body)
    .getAllByRole('definition')
    .map((value) => value.textContent);
}

describe('ProfilePage', () => {
  it('shows everything the system keeps about the person', async () => {
    fakeApi({
      'GET /api/staff/me': answerWith({
        ...profileOf(ordinaryStaff),
        assignedPositions: ['หัวหน้ากลุ่มงาน', 'เลขานุการ'],
        roles: ['admin', 'schedule_manager'],
      }),
    });
    renderWithProviders(<ProfilePage />);

    expect(await valuesOf('ชื่อ')).toEqual(['นางสาวสมมติ ตั้งใจงาน']);
    expect(await valuesOf('รหัสบุคลากร')).toEqual(['EX002']);
    expect(await valuesOf('กลุ่มงาน')).toEqual(['กลุ่มงานส่งเสริมสุขภาพ']);
    expect(await valuesOf('ตำแหน่งจริง')).toEqual(['นักวิชาการสาธารณสุขชำนาญการ']);
    expect(await valuesOf('ตำแหน่งที่ได้รับมอบหมาย')).toEqual(['หัวหน้ากลุ่มงาน', 'เลขานุการ']);
    expect(await valuesOf('ประเภทบุคลากร')).toEqual(['ข้าราชการ']);
    expect(await valuesOf('วันเกิด')).toEqual(['2 เมษายน 2528']);
    expect(screen.getAllByRole('listitem').map((role) => role.textContent)).toEqual([
      'admin',
      'ผู้ดูแลตารางงาน',
    ]);
    expect(screen.getByRole('heading', { level: 1, name: 'ข้อมูลของฉัน' })).toBeInTheDocument();
    expect(screen.getByText('ถ้าข้อมูลไม่ถูกต้อง แจ้ง admin ให้แก้ไข')).toBeInTheDocument();
  });

  it('says in words what the system does not have', async () => {
    fakeApi({
      'GET /api/staff/me': answerWith({
        ...profileOf(ordinaryStaff),
        department: null,
        birthDate: null,
      }),
    });
    renderWithProviders(<ProfilePage />);

    expect(await valuesOf('กลุ่มงาน')).toEqual(['ไม่สังกัดกลุ่มงาน']);
    expect(await valuesOf('ตำแหน่งที่ได้รับมอบหมาย')).toEqual(['ไม่มี']);
    expect(await valuesOf('วันเกิด')).toEqual(['ยังไม่มีในระบบ']);
    expect(await valuesOf('สิทธิ์เสริม')).toEqual(['ไม่มี']);
  });

  it.each([
    ['the connection fails', noConnection, 'ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง'],
    ['the server fails', errorAnswer(500, 'INTERNAL_SERVER_ERROR'), 'ถ้ายังไม่ได้ ให้แจ้ง admin'],
    ['the answer is malformed', () => Response.json({}), 'ถ้ายังไม่ได้ ให้แจ้ง admin'],
  ])('says why nothing loaded when %s, and loads again on request', async (_, failure, advice) => {
    const user = userEvent.setup();
    const api = fakeApi({ 'GET /api/staff/me': failure });
    renderWithProviders(<ProfilePage />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('โหลดข้อมูลของฉันไม่สำเร็จ');
    expect(alert).toHaveTextContent(advice);

    api['GET /api/staff/me'] = answerWith(profileOf(ordinaryStaff));
    await user.click(screen.getByRole('button', { name: 'โหลดข้อมูลอีกครั้ง' }));
    expect(await screen.findByText('EX002')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('announces loading', () => {
    fakeApi({ 'GET /api/staff/me': () => new Promise(() => {}) });
    renderWithProviders(<ProfilePage />);

    expect(screen.getByRole('status')).toHaveTextContent('กำลังโหลดข้อมูลของฉัน');
  });
});
