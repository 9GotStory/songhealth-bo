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
    expect(screen.getByRole('main')).toHaveFocus();
    expect(await screen.findByRole('combobox', { name: 'บุคลากรสมมติ' })).toBeInTheDocument();
  });

  it('tells a developer how to add people when there is nobody to choose', async () => {
    fakeApi({ 'GET /api/auth/local/staff': () => Response.json({ staff: [] }) });
    renderWithProviders(<SignInPage />);

    expect(await screen.findByText('pnpm db:seed:local')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('says beside the choice that the person has left', async () => {
    const user = userEvent.setup();
    fakeApi({
      'GET /api/auth/local/staff': localStaff,
      'POST /api/auth/local/sign-in': errorAnswer(404, 'STAFF_NOT_FOUND'),
    });
    renderWithProviders(<SignInPage />);

    await user.click(await screen.findByRole('button', { name: 'เข้าใช้ระบบ' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('ยังเข้าใช้ไม่ได้');
    const choice = screen.getByRole('combobox', { name: 'บุคลากรสมมติ' });
    expect(choice).toHaveAccessibleDescription(/บุคลากรคนนี้ไม่ปฏิบัติงานแล้ว เลือกคนอื่น/);
    expect(choice).toHaveFocus();
  });

  it('says why sign-in failed', async () => {
    const user = userEvent.setup();
    fakeApi({
      'GET /api/auth/local/staff': localStaff,
      'POST /api/auth/local/sign-in': errorAnswer(500, 'INTERNAL_SERVER_ERROR'),
    });
    renderWithProviders(<SignInPage />);

    await user.click(await screen.findByRole('button', { name: 'เข้าใช้ระบบ' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('ยังเข้าใช้ไม่ได้');
    expect(alert).toHaveTextContent('ถ้ายังไม่ได้ ให้แจ้ง admin');
    expect(screen.getByRole('button', { name: 'เข้าใช้ระบบ' })).toBeEnabled();
  });

  it('offers no fictional people in a deployed build', () => {
    vi.stubEnv('DEV', false);
    fakeApi({});
    renderWithProviders(<SignInPage />);

    expect(screen.getByText(/ส่วนนี้สำหรับบุคลากร/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'เข้าใช้ด้วย LINE' })).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });
});
