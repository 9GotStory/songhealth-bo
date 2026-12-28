import type { LineBindingRecord } from '@shared/schemas/auth';
import type { Role, StaffListEntry } from '@shared/schemas/staff';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { errorAnswer, fakeApi, noConnection } from '@/test/api';
import { renderWithProviders } from '@/test/render';
import { LineBindingCard } from './line-binding-card';

afterEach(() => {
  vi.restoreAllMocks();
});

const personOf = (id: number, name: string, roles: Role[]): StaffListEntry => ({
  id,
  code: `EX00${id}`,
  name,
  departmentId: null,
  department: null,
  position: 'นักวิชาการสาธารณสุข',
  assignedPositions: [],
  roles,
  status: 'active',
});
const officer = personOf(2, 'นางสาวสมมติ ตั้งใจงาน', []);
const admin = personOf(4, 'นางตัวแทน ช่วยเหลือ', ['admin']);

const past: Omit<LineBindingRecord, 'id' | 'status' | 'displayName'> = {
  staffId: officer.id,
  enteredCode: 'EX002',
  requestedAt: '2026-12-01T02:00:00.000Z',
  reviewedAt: '2026-12-01T03:00:00.000Z',
  reviewedBy: admin.id,
  note: '',
};
const bound: LineBindingRecord = { ...past, id: 11, status: 'approved', displayName: 'บัญชีใหม่' };
const rejected: LineBindingRecord = {
  ...past,
  id: 10,
  status: 'rejected',
  displayName: 'บัญชีแปลก',
  note: 'ไม่ใช่เจ้าตัว',
};
const withdrawn: LineBindingRecord = {
  ...past,
  id: 9,
  status: 'withdrawn',
  displayName: 'บัญชีเก่า',
  reviewedBy: null,
};

const BINDINGS = 'GET /api/auth/line-bindings/staff/2';

const answers = (bindings: LineBindingRecord[], staff = [officer, admin]) => ({
  'GET /api/staff': () => Response.json({ staff }),
  [BINDINGS]: () => Response.json({ bindings }),
});

const open = () => renderWithProviders(<LineBindingCard staff={officer} />);

const revokeButton = () => screen.findByRole('button', { name: 'ถอนการผูก LINE' });

it('shows the account that is bound, and every request with what became of it', async () => {
  fakeApi(answers([bound, rejected, withdrawn]));
  open();

  await revokeButton();
  const rows = within(screen.getByRole('list')).getAllByRole('listitem', { hidden: true });
  expect(rows).toHaveLength(3);
  expect(rows[0]).toHaveTextContent('บัญชีใหม่');
  expect(rows[0]).toHaveTextContent(`อนุมัติโดย ${admin.name}`);
  expect(rows[1]).toHaveTextContent('บัญชีแปลก');
  expect(rows[1]).toHaveTextContent('ถูกปฏิเสธ');
  expect(rows[1]).toHaveTextContent('หมายเหตุ: ไม่ใช่เจ้าตัว');
  expect(rows[2]).toHaveTextContent('ผู้ขอยกเลิก');
  expect(screen.getByText('ประวัติคำขอผูก LINE (3 คำขอ)')).toBeInTheDocument();
});

it('says so for someone who has never asked', async () => {
  fakeApi(answers([]));
  open();
  expect(await screen.findByText('ยังไม่ได้ผูกบัญชี LINE')).toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
  expect(screen.queryByText(/ประวัติคำขอ/)).not.toBeInTheDocument();
});

it('revokes after a question that says what follows, with a note', async () => {
  const user = userEvent.setup();
  const api = fakeApi(answers([bound]));
  const revoked: LineBindingRecord = { ...bound, status: 'revoked', note: 'โทรศัพท์หาย' };
  const post = vi.fn(() => {
    api[BINDINGS] = () => Response.json({ bindings: [revoked] });
    return Response.json({ binding: revoked });
  });
  api['POST /api/auth/line-bindings/11/revoke'] = post;
  open();

  await user.click(await revokeButton());
  const question = screen.getByRole('group', { name: /ถอนการผูก LINE ของ นางสาวสมมติ ตั้งใจงาน/ });
  expect(question).toHaveAccessibleName(/หลุดจากระบบทันที/);
  expect(question).not.toHaveAccessibleName(/admin คนเดียว/);
  await user.type(within(question).getByRole('textbox', { name: /หมายเหตุ/ }), 'โทรศัพท์หาย');
  expect(post).not.toHaveBeenCalled();
  await user.click(within(question).getByRole('button', { name: 'ถอนการผูก LINE' }));

  const told = await screen.findByText(`ถอนการผูก LINE ของ ${officer.name} แล้ว`);
  expect(told.closest('[role=status]')).toHaveFocus();
  expect(post).toHaveBeenCalledExactlyOnceWith({ note: 'โทรศัพท์หาย' });
  expect(await screen.findByText('ยังไม่ได้ผูกบัญชี LINE')).toBeInTheDocument();
});

it('warns before the last admin loses their account, and lets it happen', async () => {
  const user = userEvent.setup();
  fakeApi(answers([bound], [{ ...officer, roles: ['admin'] }]));
  open();

  await user.click(await revokeButton());
  const question = screen.getByRole('group', { name: /เป็น admin คนเดียว/ });
  expect(question).toHaveAccessibleName(/เจ้าของระบบ/);
  expect(within(question).getByRole('button', { name: 'ถอนการผูก LINE' })).toBeEnabled();
});

it('says why it was not revoked', async () => {
  const user = userEvent.setup();
  fakeApi({
    ...answers([bound]),
    'POST /api/auth/line-bindings/11/revoke': errorAnswer(409, 'LINE_BINDING_CHANGED'),
  });
  open();

  await user.click(await revokeButton());
  await user.click(await revokeButton());
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('ยังถอนการผูก LINE ไม่ได้');
  expect(alert).toHaveTextContent('เปลี่ยนไปแล้ว');
  expect(alert).toHaveFocus();
});

it.each([BINDINGS, 'GET /api/staff'])('says why %s did not load, and loads again', async (key) => {
  const user = userEvent.setup();
  const good = answers([bound]);
  const api = fakeApi({ ...good, [key]: noConnection });
  open();

  expect(await screen.findByRole('alert')).toHaveTextContent('โหลดการผูก LINE ไม่สำเร็จ');
  // Without the list nobody could be warned about the last admin.
  expect(screen.queryByRole('button', { name: 'ถอนการผูก LINE' })).not.toBeInTheDocument();
  Object.assign(api, good);
  await user.click(screen.getByRole('button', { name: 'โหลดการผูก LINE อีกครั้ง' }));
  expect(await revokeButton()).toBeInTheDocument();
});
