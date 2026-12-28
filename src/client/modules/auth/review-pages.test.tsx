import type { LineBindingRecord } from '@shared/schemas/auth';
import type { StaffListEntry } from '@shared/schemas/staff';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { errorAnswer, fakeApi, noConnection } from '@/test/api';
import { renderWithProviders } from '@/test/render';
import { ReviewPages } from './review-pages';

afterEach(() => {
  vi.restoreAllMocks();
});

const personOf = (id: number, name: string): StaffListEntry => ({
  id,
  code: `EX00${id}`,
  name,
  departmentId: null,
  department: null,
  position: 'นักวิชาการสาธารณสุข',
  assignedPositions: [],
  roles: [],
  status: 'active',
});
const officer = personOf(2, 'นางสาวสมมติ ตั้งใจงาน');
const colleague = personOf(3, 'นายทดลอง ใจเย็น');
const former: StaffListEntry = { ...personOf(6, 'นายจำลอง ย้ายแล้ว'), status: 'inactive' };

const requestOf = (
  id: number,
  displayName: string,
  values: Partial<LineBindingRecord> = {},
): LineBindingRecord => ({
  id,
  staffId: officer.id,
  displayName,
  enteredCode: 'ex002',
  status: 'pending',
  requestedAt: '2026-12-28T08:25:00.000Z',
  reviewedAt: null,
  reviewedBy: null,
  note: '',
  ...values,
});
const matched = requestOf(31, 'ฟ้าใส');
const rival = requestOf(32, 'บัญชีแปลก');
const unmatched = requestOf(33, 'พิมพ์ผิด', { staffId: null, enteredCode: 'EX999' });
const ofFormer = requestOf(34, 'ย้ายไปแล้ว', { staffId: former.id, enteredCode: 'EX006' });
const current = requestOf(11, 'บัญชีเดิม', {
  status: 'approved',
  reviewedAt: '2026-12-01T03:00:00.000Z',
  reviewedBy: 4,
});

const PENDING = 'GET /api/auth/line-bindings/pending';

const answers = (pending: LineBindingRecord[], ofStaff: LineBindingRecord[] = []) => ({
  'GET /api/staff': () => Response.json({ staff: [officer, colleague, former] }),
  [PENDING]: () => Response.json({ bindings: pending }),
  'GET /api/auth/line-bindings/staff/2': () => Response.json({ bindings: ofStaff }),
  'GET /api/auth/line-bindings/staff/3': () => Response.json({ bindings: [] }),
  'GET /api/auth/line-bindings/staff/6': () => Response.json({ bindings: [] }),
});

const open = (path = '') =>
  renderWithProviders(
    <Routes>
      <Route path="/binding-requests/*" element={<ReviewPages />} />
    </Routes>,
    [`/binding-requests${path}`],
  );

/** Decides as the API does: the request no longer waits after it. */
const decides = (api: ReturnType<typeof fakeApi>, request: LineBindingRecord, status: string) =>
  vi.fn((body: unknown) => {
    api[PENDING] = () => Response.json({ bindings: [] });
    return Response.json({
      binding: { ...request, staffId: officer.id, ...(body as object), status },
    });
  });

describe('the list of requests', () => {
  it('shows each with the name in LINE, the code as typed, when, and whom it matches', async () => {
    fakeApi(answers([matched, unmatched]));
    open();

    const row = (await screen.findByRole('link', { name: 'ฟ้าใส' })).closest('li')!;
    expect(row).toHaveTextContent('ex002');
    expect(row).toHaveTextContent('28 ธันวาคม 2569 เวลา 15:25 น.');
    expect(row).toHaveTextContent('นางสาวสมมติ ตั้งใจงาน');
    const other = screen.getByRole('link', { name: 'พิมพ์ผิด' }).closest('li')!;
    expect(other).toHaveTextContent('EX999');
    expect(other).toHaveTextContent('รหัสไม่ตรงกับบุคลากรคนใด');
    expect(screen.getByText('รอตรวจ 2 คำขอ')).toBeInTheDocument();
  });

  it('marks requests of several accounts for the same Staff, and someone who left', async () => {
    fakeApi(answers([matched, rival, ofFormer]));
    open();

    for (const name of ['ฟ้าใส', 'บัญชีแปลก']) {
      const row = (await screen.findByRole('link', { name })).closest('li')!;
      expect(row).toHaveTextContent('2 บัญชีขอผูกกับคนนี้');
    }
    const left = screen.getByRole('link', { name: 'ย้ายไปแล้ว' }).closest('li')!;
    expect(left).toHaveTextContent('ไม่ปฏิบัติงาน');
    expect(left).not.toHaveTextContent('บัญชีขอผูกกับคนนี้');
  });

  it('names an account whose name LINE did not tell', async () => {
    fakeApi(answers([requestOf(35, '')]));
    open();
    expect(await screen.findByRole('link', { name: 'LINE ไม่ได้บอกชื่อ' })).toBeInTheDocument();
  });

  it('says so when nothing waits', async () => {
    fakeApi(answers([]));
    open();
    expect(await screen.findByRole('heading', { name: 'ไม่มีคำขอที่รอตรวจ' })).toBeInTheDocument();
  });

  it.each([PENDING, 'GET /api/staff'])('says why %s did not load, and loads again', async (key) => {
    const user = userEvent.setup();
    const good = answers([matched]);
    const api = fakeApi({ ...good, [key]: noConnection });
    open();

    expect(await screen.findByRole('alert')).toHaveTextContent('โหลดคำขอผูก LINE ไม่สำเร็จ');
    Object.assign(api, good);
    await user.click(screen.getByRole('button', { name: 'โหลดคำขออีกครั้ง' }));
    expect(await screen.findByRole('link', { name: 'ฟ้าใส' })).toBeInTheDocument();
  });
});

describe('reviewing a request', () => {
  const approveButton = () => screen.findByRole('button', { name: 'อนุมัติคำขอ' });
  const note = () => screen.getByRole('textbox', { name: /หมายเหตุ/ });

  it('shows what tells whether it is the real person', async () => {
    fakeApi(answers([matched, rival]));
    open('/31');

    await approveButton();
    const facts = screen.getByRole('heading', { name: 'ข้อมูลคำขอ' }).parentElement!;
    for (const fact of ['ฟ้าใส', 'ex002', '28 ธันวาคม 2569 เวลา 15:25 น.', officer.name]) {
      expect(within(facts).getByText(new RegExp(fact))).toBeInTheDocument();
    }
    // The other account that asks for the same Staff.
    expect(screen.getByRole('note')).toHaveTextContent('บัญชีแปลก');
  });

  it.each([
    ['the account that the Staff has', matched, [matched, current], 'บัญชีเดิม'],
    ['that they have none', matched, [matched], 'ไม่มี'],
    ['that a Staff comes first', unmatched, [], 'เลือกบุคลากรก่อน'],
  ])('tells %s', async (_what, request, ofStaff, words) => {
    fakeApi(answers([request], ofStaff));
    open(`/${request.id}`);

    const term = await screen.findByText('บัญชีที่ผูกอยู่เดิม');
    await waitFor(() =>
      expect(within(term.parentElement!).getByRole('definition')).toHaveTextContent(words),
    );
  });

  it('approves in one step, with the note, and the list says so', async () => {
    const user = userEvent.setup();
    const api = fakeApi(answers([matched]));
    const post = decides(api, matched, 'approved');
    api['POST /api/auth/line-bindings/31/approve'] = post;
    open('/31');

    await approveButton();
    await user.type(note(), 'โทรถามแล้ว');
    await user.click(await approveButton());

    const told = await screen.findByText(`อนุมัติคำขอผูก LINE ของ ${officer.name} แล้ว`);
    expect(told.closest('[role=status]')).toHaveFocus();
    expect(post).toHaveBeenCalledExactlyOnceWith({
      staffId: 2,
      replaces: null,
      note: 'โทรถามแล้ว',
    });
    expect(screen.getByRole('heading', { level: 1, name: 'คำขอผูก LINE' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'ฟ้าใส' })).not.toBeInTheDocument();
  });

  it('asks first when the Staff loses the account they have', async () => {
    const user = userEvent.setup();
    const api = fakeApi(answers([matched], [matched, current]));
    const post = decides(api, matched, 'approved');
    api['POST /api/auth/line-bindings/31/approve'] = post;
    open('/31');

    await user.click(await screen.findByRole('button', { name: 'อนุมัติและถอนบัญชีเดิม' }));
    const question = screen.getByRole('group', { name: /บัญชีเดิม/ });
    expect(question).toHaveAccessibleName(/หลุดจากระบบทันที/);
    expect(question).toHaveFocus();
    expect(post).not.toHaveBeenCalled();

    await user.click(within(question).getByRole('button', { name: 'อนุมัติและถอนบัญชีเดิม' }));
    await screen.findByText(/อนุมัติคำขอผูก LINE ของ/);
    expect(post).toHaveBeenCalledExactlyOnceWith({ staffId: 2, replaces: current.id, note: '' });
  });

  it('needs a Staff chosen when the code matches no one, from those who work here', async () => {
    const user = userEvent.setup();
    const api = fakeApi(answers([unmatched]));
    const post = decides(api, unmatched, 'approved');
    api['POST /api/auth/line-bindings/33/approve'] = post;
    open('/33');

    await user.click(await approveButton());
    const choice = screen.getByRole('combobox', { name: 'บุคลากรที่จะผูกกับบัญชีนี้' });
    expect(choice).toHaveAccessibleDescription(/เลือกบุคลากร/);
    expect(choice).toHaveFocus();
    expect(post).not.toHaveBeenCalled();
    expect(within(choice).queryByRole('option', { name: /ย้ายแล้ว/ })).not.toBeInTheDocument();

    await user.selectOptions(choice, within(choice).getByRole('option', { name: /ใจเย็น/ }));
    await user.click(await approveButton());
    await screen.findByText(`อนุมัติคำขอผูก LINE ของ ${colleague.name} แล้ว`);
    expect(post).toHaveBeenCalledExactlyOnceWith({ staffId: 3, replaces: null, note: '' });
  });

  it('gives the reason in place of the button for someone who no longer works here', async () => {
    fakeApi(answers([ofFormer]));
    open('/34');

    expect(await screen.findByText(/คนนี้ไม่ปฏิบัติงาน จึงอนุมัติไม่ได้/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /อนุมัติ/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ปฏิเสธคำขอ' })).toBeEnabled();
  });

  it('rejects after a question that tells what the sender will read', async () => {
    const user = userEvent.setup();
    const api = fakeApi(answers([unmatched]));
    const post = decides(api, unmatched, 'rejected');
    api['POST /api/auth/line-bindings/33/reject'] = post;
    open('/33');

    await approveButton();
    expect(note()).toHaveAccessibleDescription(/ผู้ขอจะเห็น/);
    await user.type(note(), 'ไม่พบรหัสนี้');
    await user.click(screen.getByRole('button', { name: 'ปฏิเสธคำขอ' }));
    const question = screen.getByRole('group', { name: /พิมพ์ผิด/ });
    expect(question).toHaveAccessibleName(/ไม่พบรหัสนี้/);
    expect(post).not.toHaveBeenCalled();

    await user.click(within(question).getByRole('button', { name: 'ปฏิเสธคำขอ' }));
    await screen.findByText('ปฏิเสธคำขอผูก LINE ของบัญชี พิมพ์ผิด แล้ว');
    expect(post).toHaveBeenCalledExactlyOnceWith({ note: 'ไม่พบรหัสนี้' });
  });

  it('cannot be sent twice, and says why it failed', async () => {
    const user = userEvent.setup();
    let fail = () => {};
    fakeApi({
      ...answers([matched]),
      'POST /api/auth/line-bindings/31/approve': () =>
        new Promise((_, reject) => {
          fail = () => reject(new TypeError('Failed to fetch'));
        }),
    });
    open('/31');

    await user.click(await approveButton());
    expect(screen.getByRole('button', { name: 'กำลังอนุมัติ…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'ปฏิเสธคำขอ' })).toBeDisabled();
    fail();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('ยังบันทึกผลการตรวจไม่ได้');
    expect(alert).toHaveTextContent('ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง');
    expect(alert).toHaveFocus();
    expect(await approveButton()).toBeEnabled();
  });

  it('says so when someone else decided it first', async () => {
    const user = userEvent.setup();
    const api = fakeApi(answers([matched]));
    api['POST /api/auth/line-bindings/31/approve'] = () => {
      api[PENDING] = () => Response.json({ bindings: [] });
      return errorAnswer(409, 'LINE_BINDING_CHANGED')();
    };
    open('/31');

    await user.click(await approveButton());
    const gone = await screen.findByText('คำขอนี้ไม่รอตรวจแล้ว');
    await waitFor(() => expect(gone.closest('[tabindex]')).toHaveFocus());
    expect(screen.getByRole('link', { name: 'กลับไปคำขอผูก LINE' })).toBeInTheDocument();
  });

  it('asks after all when the Staff got an account while the page was open', async () => {
    const user = userEvent.setup();
    const api = fakeApi(answers([matched]));
    api['POST /api/auth/line-bindings/31/approve'] = () => {
      api['GET /api/auth/line-bindings/staff/2'] = () =>
        Response.json({ bindings: [matched, current] });
      return errorAnswer(409, 'CHANGED_MEANWHILE')();
    };
    open('/31');

    await user.click(await approveButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('ยังบันทึกผลการตรวจไม่ได้');
    expect(await screen.findByRole('button', { name: 'อนุมัติและถอนบัญชีเดิม' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'อนุมัติคำขอ' })).not.toBeInTheDocument();
  });

  it('waits to approve until it knows whether the Staff has an account', async () => {
    const user = userEvent.setup();
    const good = answers([matched]);
    const key = 'GET /api/auth/line-bindings/staff/2';
    const api = fakeApi({ ...good, [key]: noConnection });
    open('/31');

    expect(await screen.findByRole('alert')).toHaveTextContent('ตรวจบัญชีเดิมของคนนี้ไม่ได้');
    expect(screen.queryByRole('button', { name: 'อนุมัติคำขอ' })).not.toBeInTheDocument();
    Object.assign(api, good);
    await user.click(screen.getByRole('button', { name: 'ตรวจบัญชีเดิมอีกครั้ง' }));
    expect(await approveButton()).toBeEnabled();
  });

  it.each(['/99', '/abc'])('answers an address that names no request: %s', async (path) => {
    fakeApi(answers([matched]));
    open(path);
    expect(
      await screen.findByText(path === '/99' ? 'คำขอนี้ไม่รอตรวจแล้ว' : 'ไม่พบหน้านี้'),
    ).toBeInTheDocument();
  });
});
