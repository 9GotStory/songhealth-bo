import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { openFilters } from '@/test/filters';
import { renderWithProviders } from '@/test/render';
// The app loads this page on demand. Loaded here first, a busy machine cannot make a test time out.
import './design-sample';

// "Today" of the samples is Wednesday 16 December 2026.
const TODAY = 'วันนี้ พุธ 16 ธันวาคม 2569';

async function openSchedule(search = '') {
  const user = userEvent.setup();
  renderWithProviders(<App />, [`/design/tasks${search}`]);
  await screen.findByRole('heading', { level: 1, name: 'ตารางงาน' });
  return user;
}

const dayNames = () =>
  within(screen.getByRole('main'))
    .getAllByRole('heading', { level: 2 })
    .map((heading) => heading.textContent);
const day = (name: string) => screen.getByRole('region', { name });
const rowsOf = (name: string) => within(day(name)).getAllByRole('listitem');
const month = () => screen.getByRole('combobox', { name: 'เดือน' });
const choose = async (user: Awaited<ReturnType<typeof openSchedule>>, filter: string, to: string) =>
  user.selectOptions(screen.getByRole('combobox', { name: filter }), to);

describe('sample schedule', () => {
  it('puts today first and folds the days that have passed', async () => {
    const user = await openSchedule();

    expect(dayNames().slice(0, 2)).toEqual([TODAY, 'พรุ่งนี้ พฤหัสบดี 17 ธันวาคม 2569']);
    expect(screen.getByText('ประชุมคณะกรรมการกองทุน')).not.toBeVisible();

    await user.click(screen.getByText(/^วันที่ผ่านมาในเดือนนี้/));
    expect(screen.getByText('ประชุมคณะกรรมการกองทุน')).toBeVisible();
  });

  it('keeps today first when nothing is on', async () => {
    await openSchedule('?state=quiet');

    expect(dayNames()[0]).toBe(TODAY);
    expect(day(TODAY)).toHaveTextContent('วันนี้ไม่มีงาน');
  });

  it("leaves out someone else's draft", async () => {
    await openSchedule();

    expect(day('จันทร์ 21 ธันวาคม 2569')).not.toHaveTextContent('ประชุมเตรียมแผนปีหน้า');
  });

  it('closes the calendar with Escape', async () => {
    const user = await openSchedule();
    const button = screen.getByRole('button', { name: 'เลือกวันจากปฏิทิน' });
    await user.click(button);
    await user.tab();
    await user.keyboard('{Escape}');

    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
  });

  it('shows a birthday without saying that the day has no task', async () => {
    await openSchedule();

    const birthday = day('พฤหัสบดี 24 ธันวาคม 2569');
    expect(birthday).toHaveTextContent('วันเกิดนายทดลอง ใจเย็น');
    expect(birthday).not.toHaveTextContent('ไม่มีงาน');
  });

  it('shows a birthday of 29 February on the 28th in a year without one', async () => {
    await openSchedule('?month=2027-02');

    expect(day('อาทิตย์ 28 กุมภาพันธ์ 2570')).toHaveTextContent('นายตัวอย่าง นำทาง');
  });

  it('orders a day by time, then whole days, then birthdays', async () => {
    await openSchedule();

    const titles = within(day(TODAY)).getAllByRole('heading', { level: 3 });
    expect(titles.map((title) => title.textContent)).toEqual([
      'รณรงค์ตรวจสุขภาพประจำปี',
      'ประชุมประจำเดือน',
      'ลงพื้นที่ควบคุมโรคไข้เลือดออก',
      'เตรียมเอกสารรับการตรวจราชการ',
      'นางตัวแทน ช่วยเหลือ',
    ]);
  });

  it('says in words what kind of row each one is', async () => {
    await openSchedule();
    const [campaign, meeting, visit, draft, birthday] = rowsOf(TODAY);

    expect(campaign).toHaveTextContent('วันที่ 2 จาก 3 (15 ถึง 17 ธ.ค.)');
    expect(meeting).toHaveTextContent('09:00ถึง 12:00');
    expect(meeting).toHaveTextContent('ทุกคน');
    expect(visit).toHaveTextContent('13:30');
    expect(visit).not.toHaveTextContent('ถึง');
    expect(visit).toHaveTextContent('นายทดลอง ใจเย็น, นางสาวสมมติ ตั้งใจงาน · ฉัน');
    expect(draft).toHaveTextContent('ทั้งวัน');
    expect(draft).toHaveTextContent('ร่าง');
    expect(birthday).toHaveTextContent('วันเกิด');
    expect(within(birthday!).queryByRole('link')).not.toBeInTheDocument();

    const [nextDay, cancelled] = rowsOf('พรุ่งนี้ พฤหัสบดี 17 ธันวาคม 2569');
    expect(nextDay).toHaveTextContent('วันที่ 3 จาก 3');
    expect(cancelled).toHaveTextContent('อบรมการใช้เครื่องวัดความดัน');
    expect(cancelled).toHaveTextContent('ยกเลิก');
  });

  it('moves between months and back to today', async () => {
    const user = await openSchedule();
    expect(screen.queryByRole('button', { name: 'กลับไปวันนี้' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'เดือนถัดไป' }));
    expect(month()).toHaveDisplayValue('มกราคม 2570');
    expect(dayNames()).toContain('ศุกร์ 1 มกราคม 2570');
    expect(screen.queryByText(/^วันที่ผ่านมาในเดือนนี้/)).not.toBeInTheDocument();

    await user.selectOptions(month(), 'มีนาคม 2570');
    expect(screen.getByRole('heading', { name: 'ไม่มีรายการในเดือนมีนาคม 2570' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'กลับไปวันนี้' }));
    expect(dayNames()[0]).toBe(TODAY);
    expect(month()).toHaveFocus();
  });

  it('shows one day chosen in the calendar, and the whole month again', async () => {
    const user = await openSchedule();
    const toggle = screen.getByRole('button', { name: 'เลือกวันจากปฏิทิน' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);

    const calendar = screen.getByRole('grid', { name: 'ธันวาคม 2569' });
    expect(within(calendar).getByRole('button', { name: /^พุธ 16 ธันวาคม 2569/ })).toHaveAttribute(
      'aria-current',
      'date',
    );
    await user.click(within(calendar).getByRole('button', { name: 'จันทร์ 21 ธันวาคม 2569 มี 1 งาน' }));
    expect(dayNames()).toEqual(['จันทร์ 21 ธันวาคม 2569']);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await user.click(screen.getByRole('button', { name: 'ดูทั้งเดือน' }));
    expect(dayNames()[0]).toBe(TODAY);
  });

  it('moves through the calendar with the arrow keys', async () => {
    const user = await openSchedule();
    await user.click(screen.getByRole('button', { name: 'เลือกวันจากปฏิทิน' }));

    const calendar = screen.getByRole('grid', { name: 'ธันวาคม 2569' });
    within(calendar)
      .getByRole('button', { name: /^พุธ 16 / })
      .focus();
    await user.keyboard('{ArrowDown}{ArrowLeft}');
    expect(within(calendar).getByRole('button', { name: /^อังคาร 22 / })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(dayNames()).toEqual(['อังคาร 22 ธันวาคม 2569']);
    expect(day('อังคาร 22 ธันวาคม 2569')).toHaveTextContent('ไม่มีงานในวันที่ 22 ธันวาคม 2569');
  });

  it('narrows to my tasks, and to those I created, without birthdays', async () => {
    const user = await openSchedule();
    await openFilters(user);

    await choose(user, 'แสดง', 'งานของฉัน');
    expect(screen.getByText('ประชุมประจำเดือน')).toBeInTheDocument();
    expect(screen.getByText('ลงพื้นที่ควบคุมโรคไข้เลือดออก')).toBeInTheDocument();
    expect(screen.queryByText('เตรียมเอกสารรับการตรวจราชการ')).not.toBeInTheDocument();
    expect(screen.queryByText('วันเกิด')).not.toBeInTheDocument();

    await choose(user, 'แสดง', 'งานที่ฉันสร้าง');
    expect(screen.getByText('เตรียมเอกสารรับการตรวจราชการ')).toBeInTheDocument();
    expect(screen.queryByText('ลงพื้นที่ควบคุมโรคไข้เลือดออก')).not.toBeInTheDocument();
  });

  it('narrows by status', async () => {
    const user = await openSchedule();
    await openFilters(user);
    await choose(user, 'สถานะ', 'ยกเลิก');

    expect(screen.getByRole('status')).toHaveTextContent('พบ 1 งาน');
    expect(screen.getByText('อบรมการใช้เครื่องวัดความดัน')).toBeInTheDocument();
    expect(day(TODAY)).toHaveTextContent('วันนี้ไม่มีงานที่ตรงกับตัวกรอง');
  });

  it('searches the month, opens the days that have passed, and offers a way back', async () => {
    const user = await openSchedule();
    const search = screen.getByRole('searchbox', { name: 'ค้นหางานในเดือนนี้' });

    await user.type(search, 'กองทุน');
    expect(screen.getByText('ประชุมคณะกรรมการกองทุน')).toBeVisible();

    await user.clear(search);
    await user.type(search, 'ไม่มีงานนี้');
    await user.click(screen.getByRole('button', { name: 'ล้างตัวกรอง' }));
    expect(search).toHaveValue('');
    expect(search).toHaveFocus();
    expect(dayNames()[0]).toBe(TODAY);
  });

  it('says so when the month holds more than it can show', async () => {
    await openSchedule('?state=cut');

    expect(screen.getByRole('note')).toHaveTextContent('เดือนนี้มีงานมากจนแสดงไม่ครบ');
  });
});
