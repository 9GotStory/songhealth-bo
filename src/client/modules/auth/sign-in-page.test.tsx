import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { errorAnswer, fakeApi, noConnection, ordinaryStaff } from '@/test/api';
import { renderWithProviders } from '@/test/render';
import { SignInPage } from './sign-in-page';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const localStaff = () => Response.json({ staff: [ordinaryStaff] });

describe('SignInPage', () => {
  it('names the role of each person to choose from', async () => {
    fakeApi({
      'GET /api/auth/local/staff': () =>
        Response.json({ staff: [{ ...ordinaryStaff, roles: ['admin', 'schedule_manager'] }] }),
    });
    renderWithProviders(<SignInPage />);

    expect(await screen.findByRole('option')).toHaveTextContent(
      'นางสาวสมมติ ตั้งใจงาน (admin, ผู้ดูแลตารางงาน)',
    );
  });

  it('says why the choices did not load, and loads them again on request', async () => {
    const user = userEvent.setup();
    const api = fakeApi({ 'GET /api/auth/local/staff': noConnection });
    renderWithProviders(<SignInPage />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('โหลดรายชื่อบุคลากรสมมติไม่สำเร็จ');
    expect(alert).toHaveTextContent('ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง');

    api['GET /api/auth/local/staff'] = localStaff;
    await user.click(screen.getByRole('button', { name: 'โหลดรายชื่ออีกครั้ง' }));
    expect(await screen.findByRole('combobox', { name: 'บุคลากรสมมติ' })).toBeInTheDocument();
  });

  it('tells a developer how to add people when there is nobody to choose', async () => {
    fakeApi({ 'GET /api/auth/local/staff': () => Response.json({ staff: [] }) });
    renderWithProviders(<SignInPage />);

    expect(await screen.findByText('pnpm db:seed:local')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it.each([
    ['the person has left', errorAnswer(404, 'STAFF_NOT_FOUND'), 'เลือกคนอื่น'],
    ['the server fails', errorAnswer(500, 'INTERNAL_SERVER_ERROR'), 'ถ้ายังไม่ได้ ให้แจ้ง admin'],
  ])('says why sign-in failed when %s', async (_, failure, advice) => {
    const user = userEvent.setup();
    fakeApi({ 'GET /api/auth/local/staff': localStaff, 'POST /api/auth/local/sign-in': failure });
    renderWithProviders(<SignInPage />);

    await user.click(await screen.findByRole('button', { name: 'เข้าใช้ระบบ' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('ยังเข้าใช้ไม่ได้');
    expect(alert).toHaveTextContent(advice);
    expect(screen.getByRole('button', { name: 'เข้าใช้ระบบ' })).toBeEnabled();
  });

  it('offers no fictional people in a deployed build', () => {
    vi.stubEnv('DEV', false);
    fakeApi({});
    renderWithProviders(<SignInPage />);

    expect(screen.getByText(/ส่วนนี้สำหรับบุคลากร/)).toBeInTheDocument();
    expect(screen.getByText(/การเข้าใช้ด้วย LINE ยังไม่เปิด/)).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });
});
