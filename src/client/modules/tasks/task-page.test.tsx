import type { TaskDetails } from '@shared/schemas/tasks';
import { focusManager } from '@tanstack/react-query';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { errorAnswer, fakeApi, noConnection } from '@/test/api';
import { renderWithProviders } from '@/test/render';
import { TaskPage } from './task-page';

afterEach(() => {
  vi.restoreAllMocks();
  focusManager.setFocused(undefined);
});

const TASK: TaskDetails = {
  id: 7,
  title: 'ประชุมประจำเดือน',
  startDate: '2026-12-16',
  endDate: '2026-12-16',
  startTime: '09:00',
  endTime: '12:00',
  location: 'ห้องประชุมชั้น 2',
  description: 'เตรียมผลงาน\nส่งไฟล์ก่อนวันประชุม',
  status: 'confirmed',
  isAllStaff: false,
  assignees: [
    { id: 9, name: 'นางตัวแทน ช่วยเหลือ' },
    { id: 3, name: 'นายทดลอง ใจเย็น' },
  ],
  creator: { id: 2, name: 'นางสาวสมมติ ตั้งใจงาน' },
  updatedAt: '2026-12-14T03:20:00.000Z',
};

const PATH = 'GET /api/tasks/7';
const answerWith = (values: Partial<TaskDetails>) => () =>
  Response.json({ task: { ...TASK, ...values } });

function open(answers: Parameters<typeof fakeApi>[0], state?: object, pathname = '/tasks/7') {
  const api = fakeApi(answers);
  renderWithProviders(
    <Routes>
      <Route path="/tasks/:id" element={<TaskPage />} />
    </Routes>,
    [{ pathname, state }],
  );
  return api;
}

const pageOf = (title: string) => screen.findByRole('heading', { level: 1, name: title });

/** What the page says about one thing, a line for each value. */
const fact = (term: string) => {
  const values: (string | null)[] = [];
  let next = screen.getByText(term, { selector: 'dt' }).nextElementSibling;
  for (; next?.tagName === 'DD'; next = next.nextElementSibling) {
    values.push(next.textContent);
  }
  return values;
};

describe('the page of a task', () => {
  it('shows every field, the creator, and when it was last changed', async () => {
    open({ [PATH]: answerWith({}) });
    await pageOf('ประชุมประจำเดือน');

    expect(screen.getAllByRole('term').map((term) => term.textContent)).toEqual([
      'สถานะ',
      'วันที่',
      'เวลา',
      'สถานที่',
      'ผู้รับผิดชอบ',
      'รายละเอียด',
      'ผู้สร้าง',
      'แก้ไขล่าสุด',
    ]);
    expect(fact('สถานะ')).toEqual(['ยืนยันแล้ว']);
    expect(fact('วันที่')).toEqual(['พุธ 16 ธันวาคม 2569']);
    expect(fact('เวลา')).toEqual(['09:00 ถึง 12:00 น.']);
    expect(fact('สถานที่')).toEqual(['ห้องประชุมชั้น 2']);
    expect(fact('ผู้รับผิดชอบ')).toEqual(['นางตัวแทน ช่วยเหลือ', 'นายทดลอง ใจเย็น']);
    expect(fact('รายละเอียด')).toEqual(['เตรียมผลงาน\nส่งไฟล์ก่อนวันประชุม']);
    expect(fact('ผู้สร้าง')).toEqual(['นางสาวสมมติ ตั้งใจงาน']);
    expect(fact('แก้ไขล่าสุด')).toEqual(['14 ธันวาคม 2569 เวลา 10:20 น.']);
  });

  it('says what was not given, and that an Imported Task has no creator', async () => {
    const empty = { startTime: null, endTime: null, location: '', description: '' };
    open({ [PATH]: answerWith({ ...empty, assignees: [], creator: null }) });
    await pageOf('ประชุมประจำเดือน');

    expect(fact('เวลา')).toEqual(['ทั้งวัน']);
    for (const term of ['สถานที่', 'ผู้รับผิดชอบ', 'รายละเอียด']) {
      expect(fact(term)).toEqual(['ไม่ได้ระบุ']);
    }
    expect(fact('ผู้สร้าง')).toEqual(['นำเข้าจากระบบเดิม']);
  });

  it('tells the days and the hours of a task for everyone that takes several days', async () => {
    open({
      [PATH]: answerWith({ endDate: '2026-12-18', endTime: null, isAllStaff: true, assignees: [] }),
    });
    await pageOf('ประชุมประจำเดือน');

    expect(fact('วันที่')).toEqual(['16 ธันวาคม 2569 ถึง 18 ธันวาคม 2569 (3 วัน)']);
    expect(fact('เวลา')).toEqual(['09:00 น. ทุกวัน']);
    expect(fact('ผู้รับผิดชอบ')).toEqual(['ทุกคน']);
  });

  it.each([
    ['draft', 'ร่างเห็นเฉพาะผู้สร้างกับผู้ดูแลตารางงาน'],
    ['cancelled', 'ยกเลิกแก้ไขและแนบไฟล์ไม่ได้จนกว่าจะกู้งานกลับ'],
  ] as const)('says what it means to be %s', async (status, words) => {
    open({ [PATH]: answerWith({ status }) });
    await pageOf('ประชุมประจำเดือน');
    expect(fact('สถานะ')).toEqual([words]);
  });

  it('leads back to the month of the Schedule that it was opened from', async () => {
    open({ [PATH]: answerWith({}) }, { schedule: '?month=2027-03', saved: 'บันทึกแล้ว' });
    await pageOf('ประชุมประจำเดือน');
    expect(screen.getByText('บันทึกแล้ว')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'ตารางงาน' })).toHaveAttribute(
      'href',
      '/tasks?month=2027-03',
    );
  });
});

describe('a task that cannot be shown', () => {
  it.each([
    ['one that does not exist, or a draft of someone else', '/tasks/7'],
    ['an address that names none', '/tasks/abc'],
  ])('is not found: %s', async (_what, pathname) => {
    open({ [PATH]: errorAnswer(404, 'TASK_NOT_FOUND') }, undefined, pathname);
    await pageOf('ไม่พบงานนี้');
    expect(screen.getByRole('link', { name: 'กลับไปตารางงาน' })).toHaveAttribute('href', '/tasks');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('goes when it is gone by the time someone comes back to the tab', async () => {
    const api = open({ [PATH]: answerWith({}) });
    await pageOf('ประชุมประจำเดือน');
    api[PATH] = errorAnswer(404, 'TASK_NOT_FOUND');
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await pageOf('ไม่พบงานนี้');
    expect(screen.queryByText('ห้องประชุมชั้น 2')).not.toBeInTheDocument();
  });

  it('says why it did not load, and loads it again on request', async () => {
    const user = userEvent.setup();
    const api = open({ [PATH]: noConnection });
    expect(screen.getByText('กำลังโหลดงาน')).toBeInTheDocument();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('โหลดงานไม่สำเร็จ');
    expect(alert).toHaveTextContent('ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง');

    api[PATH] = answerWith({});
    await user.click(screen.getByRole('button', { name: 'โหลดงานอีกครั้ง' }));
    await pageOf('ประชุมประจำเดือน');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
