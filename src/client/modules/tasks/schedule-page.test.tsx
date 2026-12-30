import type { StaffDirectoryEntry } from '@shared/schemas/staff';
import type { MonthSchedule, ScheduledTask } from '@shared/schemas/tasks';
import { focusManager } from '@tanstack/react-query';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { Link, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorAnswer, fakeApi, noConnection } from '@/test/api';
import { openFilters } from '@/test/filters';
import { renderWithProviders } from '@/test/render';
import { scheduleAddress, useOpenedFrom } from './schedule-address';
import { SchedulePage } from './schedule-page';

// Still Tuesday 15 December in UTC, and already Wednesday the 16th in Thailand.
const NOW = '2026-12-15T17:30:00.000Z';
const TODAY = 'วันนี้ พุธ 16 ธันวาคม 2569';
const TOMORROW = 'พรุ่งนี้ พฤหัสบดี 17 ธันวาคม 2569';

beforeEach(() => {
  // Only the date, so that waiting for the page still works.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  focusManager.setFocused(undefined);
});

const ME = { id: 2, name: 'นางสาวสมมติ ตั้งใจงาน' };
const COLLEAGUE = { id: 3, name: 'นายทดลอง ใจเย็น' };

let ids = 0;
const task = (
  title: string,
  startDate: string,
  values: Partial<ScheduledTask> = {},
): ScheduledTask => ({
  id: (ids += 1),
  title,
  startDate,
  endDate: startDate,
  startTime: null,
  endTime: null,
  location: '',
  description: '',
  status: 'confirmed',
  isAllStaff: false,
  assignees: [],
  creator: COLLEAGUE,
  attachmentCount: 0,
  ...values,
});

const answerWith =
  (tasks: ScheduledTask[], { isCut = false }: Partial<MonthSchedule> = {}) =>
  () =>
    Response.json({ tasks, isCut });

const birthdayOf = (id: number, name: string, birthday: string | null): StaffDirectoryEntry => ({
  id,
  name,
  departmentId: null,
  department: null,
  position: 'นักวิชาการสาธารณสุข',
  assignedPositions: [],
  birthday,
});

const DIRECTORY = 'GET /api/staff/directory';
const directoryOf =
  (...staff: StaffDirectoryEntry[]) =>
  () =>
    Response.json({ staff });

/** Nobody has a birthday unless the test says so. */
const fakeSchedule = (answers: Parameters<typeof fakeApi>[0]) =>
  fakeApi({ [DIRECTORY]: directoryOf(), ...answers });

const DECEMBER = 'GET /api/tasks?month=2026-12';
const JANUARY = 'GET /api/tasks?month=2027-01';

function Address() {
  const { pathname, search } = useLocation();
  return <output aria-label="ที่อยู่">{pathname + search}</output>;
}

/** Stands in for the page of a Task, which leads back the same way. */
function OpenedTask() {
  return <Link to={scheduleAddress(useOpenedFrom())}>กลับ</Link>;
}

const open = (search = '') =>
  renderWithProviders(
    <>
      <Routes>
        <Route path="/tasks" element={<SchedulePage viewerId={ME.id} />} />
        <Route path="/tasks/:id" element={<OpenedTask />} />
      </Routes>
      <Address />
    </>,
    [`/tasks${search}`],
  );

const address = () => screen.getByRole('status', { name: 'ที่อยู่' }).textContent;
const day = (name: string) => screen.findByRole('region', { name });
const dayNames = () =>
  screen.queryAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
const rowOf = async (title: string) =>
  (await screen.findByRole('heading', { level: 3, name: title })).closest('li')!;
const month = () => screen.getByRole('combobox', { name: 'เดือน' });

describe('the Schedule of this month', () => {
  it('starts with today in Thailand, then the days ahead that hold something', async () => {
    fakeSchedule({
      [DECEMBER]: answerWith([
        task('วันนี้มีงาน', '2026-12-16'),
        task('พรุ่งนี้มีงาน', '2026-12-17'),
        task('อีกหลายวัน', '2026-12-21'),
      ]),
    });
    open();

    expect(await day(TODAY)).toHaveTextContent('วันนี้มีงาน');
    expect(dayNames()).toEqual([TODAY, TOMORROW, 'จันทร์ 21 ธันวาคม 2569']);
    expect(screen.getByRole('heading', { level: 1, name: 'ตารางงาน' })).toBeInTheDocument();
    expect(month()).toHaveDisplayValue('ธันวาคม 2569');
  });

  it('keeps today on top when nothing is on', async () => {
    fakeSchedule({ [DECEMBER]: answerWith([task('อีกหลายวัน', '2026-12-21')]) });
    open();

    expect(await day(TODAY)).toHaveTextContent('วันนี้ไม่มีงาน');
    expect(dayNames()).toEqual([TODAY, 'จันทร์ 21 ธันวาคม 2569']);
  });

  it('folds the days that have passed, and shows them on request', async () => {
    const user = userEvent.setup();
    fakeSchedule({
      [DECEMBER]: answerWith([
        task('ผ่านไปแล้ว', '2026-12-02'),
        task('คาบเกี่ยววันนี้', '2026-12-14', { endDate: '2026-12-16' }),
      ]),
    });
    open();

    expect(await screen.findByText('ผ่านไปแล้ว')).not.toBeVisible();
    // The task of several days counts once.
    await user.click(screen.getByText('วันที่ผ่านมาในเดือนนี้ (2 งาน)'));
    expect(screen.getByText('ผ่านไปแล้ว')).toBeVisible();
    expect(dayNames()).toEqual([
      TODAY,
      'พุธ 2 ธันวาคม 2569',
      'จันทร์ 14 ธันวาคม 2569',
      'อังคาร 15 ธันวาคม 2569',
    ]);
  });

  it('has nothing to fold when no day that has passed holds a task', async () => {
    fakeSchedule({ [DECEMBER]: answerWith([]) });
    open();

    await day(TODAY);
    expect(screen.queryByText(/^วันที่ผ่านมา/)).not.toBeInTheDocument();
  });
});

describe('a day', () => {
  it('goes by start time, then whole days, and by title when those are the same', async () => {
    fakeSchedule({
      [DECEMBER]: answerWith([
        task('ข ทั้งวัน', '2026-12-16'),
        task('ก ทั้งวัน', '2026-12-16'),
        task('บ่าย', '2026-12-16', { startTime: '13:30' }),
        // It starts with เ, which Thai sorts by the ก behind it.
        task('เก้าโมง', '2026-12-16', { startTime: '09:00' }),
        task('ขอเก้าโมง', '2026-12-16', { startTime: '09:00', status: 'cancelled' }),
        task('เช้าของงานหลายวัน', '2026-12-15', { endDate: '2026-12-17', startTime: '08:30' }),
      ]),
    });
    open();

    const titles = within(await day(TODAY)).getAllByRole('heading', { level: 3 });
    expect(titles.map((title) => title.textContent)).toEqual([
      'เช้าของงานหลายวัน',
      'เก้าโมง',
      'ขอเก้าโมง',
      'บ่าย',
      'ก ทั้งวัน',
      'ข ทั้งวัน',
    ]);
  });

  it('repeats a task of several days on each of them, and says which day it is', async () => {
    fakeSchedule({
      [DECEMBER]: answerWith([task('ตั้งจุดบริการ', '2026-12-30', { endDate: '2027-01-02' })]),
      [JANUARY]: answerWith([task('ตั้งจุดบริการ', '2026-12-30', { endDate: '2027-01-02' })]),
    });
    const { unmount } = open();

    expect(await day('พุธ 30 ธันวาคม 2569')).toHaveTextContent('วันที่ 1 จาก 4 (30 ธ.ค. ถึง 2 ม.ค.)');
    expect(await day('พฤหัสบดี 31 ธันวาคม 2569')).toHaveTextContent('วันที่ 2 จาก 4');
    unmount();

    open('?month=2027-01');
    expect(await day('ศุกร์ 1 มกราคม 2570')).toHaveTextContent('วันที่ 3 จาก 4');
    expect(dayNames()).toEqual(['ศุกร์ 1 มกราคม 2570', 'เสาร์ 2 มกราคม 2570']);
  });
});

describe('a task', () => {
  it('shows its hours, or that it takes the whole day', async () => {
    fakeSchedule({
      [DECEMBER]: answerWith([
        task('มีเวลาสิ้นสุด', '2026-12-16', { startTime: '09:00', endTime: '12:00' }),
        task('มีแค่เวลาเริ่ม', '2026-12-16', { startTime: '13:30' }),
        task('ไม่มีเวลา', '2026-12-16'),
      ]),
    });
    open();

    expect(await rowOf('มีเวลาสิ้นสุด')).toHaveTextContent('09:00ถึง 12:00');
    expect(await rowOf('มีแค่เวลาเริ่ม')).toHaveTextContent('13:30');
    expect(await rowOf('มีแค่เวลาเริ่ม')).not.toHaveTextContent('ถึง');
    expect(await rowOf('ไม่มีเวลา')).toHaveTextContent('ทั้งวัน');
  });

  it('names its assignees in the order given and marks the one who is looking', async () => {
    fakeSchedule({
      [DECEMBER]: answerWith([
        task('มีรายชื่อ', '2026-12-16', { assignees: [COLLEAGUE, ME], location: 'ศาลาตัวอย่าง' }),
        task('ของทุกคน', '2026-12-16', { isAllStaff: true }),
      ]),
    });
    open();

    const named = await rowOf('มีรายชื่อ');
    expect(named).toHaveTextContent('นายทดลอง ใจเย็น, นางสาวสมมติ ตั้งใจงาน · ฉัน');
    expect(named).toHaveTextContent('ศาลาตัวอย่าง');
    expect(within(await rowOf('ของทุกคน')).getByText('ทุกคน')).toBeInTheDocument();
  });

  it('tells how many files it has, and nothing when there are none', async () => {
    fakeSchedule({
      [DECEMBER]: answerWith([
        task('มีไฟล์', '2026-12-16', { attachmentCount: 3 }),
        task('ไม่มีไฟล์', '2026-12-16'),
      ]),
    });
    open();

    expect(await rowOf('มีไฟล์')).toHaveTextContent('ไฟล์แนบ 3 ไฟล์');
    expect(await rowOf('ไม่มีไฟล์')).not.toHaveTextContent('ไฟล์แนบ');
  });

  it('says in words that it is a draft or cancelled, and nothing when confirmed', async () => {
    fakeSchedule({
      [DECEMBER]: answerWith([
        task('ยังไม่ยืนยัน', '2026-12-16', { status: 'draft' }),
        task('ไม่จัดแล้ว', '2026-12-16', { status: 'cancelled' }),
        task('จัดแน่', '2026-12-16'),
      ]),
    });
    open();

    expect(within(await rowOf('ยังไม่ยืนยัน')).getByText('ร่าง')).toBeInTheDocument();
    expect(within(await rowOf('ไม่จัดแล้ว')).getByText('ยกเลิก')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'ไม่จัดแล้ว' })).toHaveClass('line-through');
    expect(screen.getByRole('heading', { name: 'ยังไม่ยืนยัน' })).not.toHaveClass('line-through');
    expect((await rowOf('จัดแน่')).textContent).toBe('ทั้งวันจัดแน่');
  });
});

describe('opening a task', () => {
  it('is by a link that covers its row and is named by its title', async () => {
    const [timed, cancelled] = [
      task('มีเวลา', '2026-12-16', { startTime: '09:00' }),
      task('ไม่จัดแล้ว', '2026-12-16', { status: 'cancelled' }),
    ];
    fakeSchedule({ [DECEMBER]: answerWith([timed, cancelled]) });
    open();

    for (const { id, title } of [timed, cancelled]) {
      expect(await screen.findByRole('link', { name: title })).toHaveAttribute(
        'href',
        `/tasks/${id}`,
      );
    }
  });
});

describe('moving between months', () => {
  it('keeps the month in the address, shows every day of it, and leads back to today', async () => {
    const user = userEvent.setup();
    fakeSchedule({
      [DECEMBER]: answerWith([]),
      'GET /api/tasks?month=2026-11': answerWith([task('เดือนก่อน', '2026-11-03')]),
      'GET /api/tasks?month=2026-10': answerWith([]),
    });
    open();
    await day(TODAY);
    expect(screen.queryByRole('button', { name: 'กลับไปวันนี้' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'เดือนก่อนหน้า' }));
    expect(await day('อังคาร 3 พฤศจิกายน 2569')).toHaveTextContent('เดือนก่อน');
    expect(screen.queryByText(/^วันที่ผ่านมา/)).not.toBeInTheDocument();
    expect(address()).toBe('/tasks?month=2026-11');

    await user.selectOptions(month(), 'ตุลาคม 2569');
    expect(
      await screen.findByRole('heading', { name: 'ไม่มีรายการในเดือนตุลาคม 2569' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/กดเพิ่มงานเพื่อลงงานในเดือนนี้/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'กลับไปวันนี้' }));
    expect(await day(TODAY)).toBeInTheDocument();
    expect(address()).toBe('/tasks');
    expect(month()).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'กลับไปวันนี้' })).not.toBeInTheDocument();
  });

  it('opens the month in the address, however far away, and goes on from there', async () => {
    const user = userEvent.setup();
    fakeSchedule({
      'GET /api/tasks?month=2019-01': answerWith([task('นานมาแล้ว', '2019-01-08')]),
      'GET /api/tasks?month=2019-02': answerWith([task('เดือนถัดมา', '2019-02-01')]),
    });
    open('?month=2019-01');

    expect(await rowOf('นานมาแล้ว')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'เดือนถัดไป' }));
    expect(await rowOf('เดือนถัดมา')).toBeInTheDocument();
    expect(month()).toHaveDisplayValue('กุมภาพันธ์ 2562');
  });

  it('opens this month for an address that names no real one', async () => {
    fakeSchedule({ [DECEMBER]: answerWith([]) });
    open('?month=2026-13');

    expect(await day(TODAY)).toBeInTheDocument();
  });
});

describe('choosing a day', () => {
  const calendarButton = () => screen.getByRole('button', { name: 'เลือกวันจากปฏิทิน' });
  const calendar = (name = 'ธันวาคม 2569') => within(screen.getByRole('grid', { name }));
  const MONDAY = 'จันทร์ 21 ธันวาคม 2569';

  it('says in words which days hold a task, and shows only the day pressed', async () => {
    const user = userEvent.setup();
    fakeSchedule({
      [DECEMBER]: answerWith([
        task('วันนี้มีงาน', '2026-12-16'),
        task('เช้าวันจันทร์', '2026-12-21'),
        task('คาบเกี่ยววันจันทร์', '2026-12-20', { endDate: '2026-12-22' }),
      ]),
    });
    open();
    await day(TODAY);

    expect(calendarButton()).toHaveAttribute('aria-expanded', 'false');
    await user.click(calendarButton());
    expect(calendarButton()).toHaveAttribute('aria-expanded', 'true');
    expect(calendar().getByRole('button', { name: /^พุธ 16 / })).toHaveAttribute(
      'aria-current',
      'date',
    );
    expect(calendar().getByRole('button', { name: /^พุธ 23 / })).toHaveAccessibleName(
      'พุธ 23 ธันวาคม 2569',
    );
    await user.click(calendar().getByRole('button', { name: `${MONDAY} มี 2 งาน` }));

    expect(dayNames()).toEqual([MONDAY]);
    expect(address()).toBe('/tasks?day=2026-12-21');
    // The calendar no longer stands between the button and the list.
    expect(calendarButton()).toHaveAttribute('aria-expanded', 'false');
    expect(calendarButton()).toHaveFocus();
  });

  it('leads back to the whole month, and to today', async () => {
    const user = userEvent.setup();
    fakeSchedule({
      [DECEMBER]: answerWith([]),
      [JANUARY]: answerWith([task('ปีใหม่', '2027-01-05'), task('อีกวัน', '2027-01-20')]),
    });
    open('?day=2027-01-05');

    expect(await day('อังคาร 5 มกราคม 2570')).toHaveTextContent('ปีใหม่');
    expect(dayNames()).toHaveLength(1);
    expect(month()).toHaveDisplayValue('มกราคม 2570');

    await user.click(screen.getByRole('button', { name: 'ดูทั้งเดือน' }));
    expect(dayNames()).toHaveLength(2);
    expect(address()).toBe('/tasks?month=2027-01');
    expect(month()).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'ดูทั้งเดือน' })).not.toBeInTheDocument();

    await user.click(calendarButton());
    await user.click(calendar('มกราคม 2570').getByRole('button', { name: /^พุธ 20 / }));
    expect(address()).toBe('/tasks?day=2027-01-20');
    await user.click(screen.getByRole('button', { name: 'กลับไปวันนี้' }));
    expect(await day(TODAY)).toBeInTheDocument();
    expect(address()).toBe('/tasks');
    expect(month()).toHaveFocus();
  });

  it('offers the way to today for another day of this month, and not for today', async () => {
    const user = userEvent.setup();
    fakeSchedule({ [DECEMBER]: answerWith([]) });
    open();
    await day(TODAY);
    await user.click(calendarButton());
    await user.click(calendar().getByRole('button', { name: /^อังคาร 22 / }));

    expect(await day('อังคาร 22 ธันวาคม 2569')).toHaveTextContent('ไม่มีงานในวันที่ 22 ธันวาคม 2569');
    expect(screen.getByRole('button', { name: 'กลับไปวันนี้' })).toBeInTheDocument();

    await user.click(calendarButton());
    await user.click(calendar().getByRole('button', { name: /^พุธ 16 / }));
    expect(await day(TODAY)).toHaveTextContent('วันนี้ไม่มีงาน');
    expect(screen.queryByRole('button', { name: 'กลับไปวันนี้' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ดูทั้งเดือน' })).toBeInTheDocument();
  });

  it('works with the keyboard alone, and Escape folds the calendar', async () => {
    const user = userEvent.setup();
    fakeSchedule({ [DECEMBER]: answerWith([]) });
    open();
    await day(TODAY);

    calendarButton().focus();
    await user.keyboard('{Enter}');
    await user.tab();
    expect(calendar().getByRole('button', { name: /^พุธ 16 / })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(calendarButton()).toHaveAttribute('aria-expanded', 'false');
    expect(calendarButton()).toHaveFocus();

    await user.keyboard('{Enter}');
    await user.tab();
    await user.keyboard('{ArrowDown}{Enter}');
    expect(address()).toBe('/tasks?day=2026-12-23');
  });

  it('leaves the day behind when another month is chosen', async () => {
    const user = userEvent.setup();
    fakeSchedule({ [DECEMBER]: answerWith([]), [JANUARY]: answerWith([]) });
    open('?day=2026-12-21');
    await day(MONDAY);

    await user.click(screen.getByRole('button', { name: 'เดือนถัดไป' }));
    expect(address()).toBe('/tasks?month=2027-01');
  });

  it('shows the month for an address that names no real day', async () => {
    fakeSchedule({ [DECEMBER]: answerWith([]) });
    open('?day=2026-12-32');

    expect(await day(TODAY)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'ดูทั้งเดือน' })).not.toBeInTheDocument();
  });
});

describe('searching', () => {
  const search = () => screen.getByRole('searchbox', { name: 'ค้นหางานในเดือนนี้' });
  const titles = () =>
    screen.queryAllByRole('heading', { level: 3 }).map((heading) => heading.textContent);

  it.each([
    ['its title', 'covid'],
    ['its location', 'ศาลา'],
    ['the name of an assignee', 'ใจเย็น'],
    ['its description', 'เอกสาร'],
  ])('finds a task by %s, in either case', async (_, words) => {
    const user = userEvent.setup();
    fakeSchedule({
      [DECEMBER]: answerWith([
        task('ตรวจ COVID', '2026-12-16', {
          location: 'ศาลาตัวอย่าง',
          assignees: [COLLEAGUE],
          description: 'เตรียมเอกสารให้ครบ',
        }),
        task('อย่างอื่น', '2026-12-16'),
      ]),
    });
    open();
    await day(TODAY);
    await user.type(search(), words);

    expect(titles()).toEqual(['ตรวจ COVID']);
    expect(screen.getByText('พบ 1 งาน')).toHaveAttribute('role', 'status');
    expect(address()).toBe(`/tasks?q=${encodeURIComponent(words)}`);
  });

  it('counts a task of several days once', async () => {
    fakeSchedule({
      [DECEMBER]: answerWith([
        task('หลายวัน', '2026-12-16', { endDate: '2026-12-18' }),
        task('วันเดียว', '2026-12-16'),
      ]),
    });
    open();

    expect(await screen.findByText('พบ 2 งาน')).toBeInTheDocument();
  });

  it('opens the days that have passed, and folds them again without words', async () => {
    const user = userEvent.setup();
    fakeSchedule({ [DECEMBER]: answerWith([task('ประชุมกองทุน', '2026-12-02')]) });
    open();
    expect(await screen.findByText('ประชุมกองทุน')).not.toBeVisible();

    await user.type(search(), 'กองทุน');
    expect(screen.getByText('ประชุมกองทุน')).toBeVisible();
    expect(await day(TODAY)).toHaveTextContent('วันนี้ไม่มีงานที่ตรงกับตัวกรอง');

    await user.clear(search());
    expect(screen.getByText('ประชุมกองทุน')).not.toBeVisible();
  });

  it('marks only the days with something found in the calendar', async () => {
    const user = userEvent.setup();
    fakeSchedule({
      [DECEMBER]: answerWith([task('ประชุม', '2026-12-21'), task('อบรม', '2026-12-22')]),
    });
    open('?q=ประชุม');
    await day(TODAY);
    await user.click(screen.getByRole('button', { name: 'เลือกวันจากปฏิทิน' }));

    const names = screen
      .getAllByRole('button', { name: /มี \d+ งาน/ })
      .map((button) => button.getAttribute('aria-label'));
    expect(names).toEqual(['จันทร์ 21 ธันวาคม 2569 มี 1 งาน']);
  });

  it('offers to clear what finds nothing, and keeps the month and the day', async () => {
    const user = userEvent.setup();
    fakeSchedule({ [JANUARY]: answerWith([task('ปีใหม่', '2027-01-05')]) });
    open('?day=2027-01-05&q=ไม่มีงานนี้');

    expect(await screen.findByRole('heading', { name: 'ไม่พบงานที่ตรงกับตัวกรอง' })).toBeInTheDocument();
    expect(screen.getByText('พบ 0 งาน')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'ล้างตัวกรอง' }));

    expect(titles()).toEqual(['ปีใหม่']);
    expect(address()).toBe('/tasks?day=2027-01-05');
    expect(search()).toHaveValue('');
    expect(search()).toHaveFocus();
  });
});

describe('filtering', () => {
  const choose = async (user: UserEvent, filter: string, to: string) =>
    user.selectOptions(screen.getByRole('combobox', { name: filter }), to);
  const choicesOf = (filter: string) =>
    within(screen.getByRole('combobox', { name: filter }))
      .getAllByRole('option')
      .map((option) => option.textContent);

  const everyKind = () =>
    answerWith([
      task('ฉันรับผิดชอบ', '2026-12-16', { assignees: [COLLEAGUE, ME] }),
      task('ของทุกคน', '2026-12-16', { isAllStaff: true, status: 'cancelled' }),
      task('ฉันสร้าง', '2026-12-16', { creator: ME }),
      task('ร่างที่ฉันสร้าง', '2026-12-16', { creator: ME, status: 'draft' }),
      task('ของคนอื่น', '2026-12-16', { assignees: [COLLEAGUE] }),
      task('นำเข้า', '2026-12-16', { creator: null }),
    ]);

  it('offers what to show and which status, with everything shown at first', async () => {
    const user = userEvent.setup();
    fakeSchedule({ [DECEMBER]: everyKind() });
    open();
    await openFilters(user);

    expect(choicesOf('แสดง')).toEqual(['ทุกรายการ', 'เฉพาะงาน', 'งานของฉัน', 'งานที่ฉันสร้าง']);
    expect(choicesOf('สถานะ')).toEqual(['ทุกสถานะ', 'ร่าง', 'ยืนยันแล้ว', 'ยกเลิก']);
    expect(await screen.findByText('พบ 6 งาน')).toBeInTheDocument();
  });

  it.each([
    ['แสดง', 'เฉพาะงาน', 'show=tasks', 6, undefined],
    ['แสดง', 'งานของฉัน', 'show=mine', 2, ['ของทุกคน', 'ฉันรับผิดชอบ']],
    ['แสดง', 'งานที่ฉันสร้าง', 'show=created', 2, ['ฉันสร้าง', 'ร่างที่ฉันสร้าง']],
    ['สถานะ', 'ร่าง', 'status=draft', 1, ['ร่างที่ฉันสร้าง']],
    ['สถานะ', 'ยกเลิก', 'status=cancelled', 1, ['ของทุกคน']],
    ['สถานะ', 'ยืนยันแล้ว', 'status=confirmed', 4, undefined],
  ])('narrows %s to %s', async (filter, choice, inAddress, count, titles) => {
    const user = userEvent.setup();
    fakeSchedule({ [DECEMBER]: everyKind() });
    open();
    await day(TODAY);
    await openFilters(user);
    await choose(user, filter, choice);

    expect(screen.getByText(`พบ ${count} งาน`)).toBeInTheDocument();
    expect(address()).toBe(`/tasks?${inAddress}`);
    const found = screen.getAllByRole('heading', { level: 3 }).map((title) => title.textContent);
    expect(found).toHaveLength(count);
    if (titles) {
      expect(found).toEqual(titles);
    }
  });

  it('combines the search with both filters, and clears them together', async () => {
    const user = userEvent.setup();
    fakeSchedule({ [DECEMBER]: everyKind() });
    open('?q=ฉัน&show=created&status=draft');

    expect(await screen.findByText('พบ 1 งาน')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'กรอง (2)' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'เลิกกรอง งานที่ฉันสร้าง' }));
    expect(address()).toBe(`/tasks?q=${encodeURIComponent('ฉัน')}&status=draft`);

    await user.type(screen.getByRole('searchbox'), 'ไม่มี');
    await user.click(screen.getByRole('button', { name: 'ล้างตัวกรอง' }));
    expect(address()).toBe('/tasks');
    expect(screen.getByText('พบ 6 งาน')).toBeInTheDocument();
  });

  it('opens the days that have passed', async () => {
    fakeSchedule({ [DECEMBER]: answerWith([task('ผ่านไปแล้ว', '2026-12-02')]) });
    open('?status=confirmed');

    expect(await screen.findByText('ผ่านไปแล้ว')).toBeVisible();
  });

  it('opens the days that have passed again when the filters change', async () => {
    const user = userEvent.setup();
    fakeSchedule({ [DECEMBER]: answerWith([task('ผ่านไปแล้ว', '2026-12-02')]) });
    open('?status=confirmed');
    await user.click(await screen.findByText('วันที่ผ่านมาในเดือนนี้ (1 งาน)'));
    expect(screen.getByText('ผ่านไปแล้ว')).not.toBeVisible();

    await user.type(screen.getByRole('searchbox'), 'ผ่าน');
    expect(screen.getByText('ผ่านไปแล้ว')).toBeVisible();
  });

  it('shows everything for an address that names no real choice', async () => {
    fakeSchedule({ [DECEMBER]: everyKind() });
    open('?show=leave&status=done');

    expect(await screen.findByText('พบ 6 งาน')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'กรอง' })).toBeInTheDocument();
  });

  it('keeps the filters in another month, and on the way to a task', async () => {
    const user = userEvent.setup();
    const mine = task('ปีใหม่', '2027-01-05', { creator: ME });
    fakeSchedule({ [DECEMBER]: everyKind(), [JANUARY]: answerWith([mine]) });
    open('?q=ปี&show=created');
    await user.click(await screen.findByRole('button', { name: 'เดือนถัดไป' }));
    await user.click(await screen.findByRole('link', { name: 'ปีใหม่' }));

    expect(screen.getByRole('link', { name: 'กลับ' })).toHaveAttribute(
      'href',
      `/tasks?q=${encodeURIComponent('ปี')}&show=created&month=2027-01`,
    );
  });
});

describe('birthdays', () => {
  const FRIEND = birthdayOf(4, 'นางตัวแทน ช่วยเหลือ', '12-16');

  it('stand last in their day, are no link, and are counted by themselves', async () => {
    fakeSchedule({
      [DIRECTORY]: directoryOf(FRIEND, birthdayOf(5, 'นายไม่บอก วันเกิด', null)),
      [DECEMBER]: answerWith([task('ทั้งวัน', '2026-12-16')]),
    });
    open();

    const row = await rowOf(FRIEND.name);
    expect(row).toHaveTextContent('วันเกิดนางตัวแทน ช่วยเหลือ');
    expect(within(row).queryByRole('link')).not.toBeInTheDocument();
    const titles = within(await day(TODAY)).getAllByRole('heading', { level: 3 });
    expect(titles.map((title) => title.textContent)).toEqual(['ทั้งวัน', FRIEND.name]);
    expect(screen.getByText('พบ 1 งาน และวันเกิด 1 คน')).toBeInTheDocument();
    expect(screen.queryByText('นายไม่บอก วันเกิด')).not.toBeInTheDocument();
  });

  it('give a day its place without a word about tasks, except today', async () => {
    fakeSchedule({
      [DIRECTORY]: directoryOf(FRIEND, birthdayOf(5, 'นายทดลอง ใจเย็น', '12-24')),
      [DECEMBER]: answerWith([]),
    });
    open();

    const christmasEve = await day('พฤหัสบดี 24 ธันวาคม 2569');
    expect(christmasEve).toHaveTextContent('นายทดลอง ใจเย็น');
    expect(christmasEve).not.toHaveTextContent('ไม่มีงาน');
    expect(await day(TODAY)).toHaveTextContent('วันนี้ไม่มีงาน');
    expect(await day(TODAY)).toHaveTextContent(FRIEND.name);
  });

  it('come back every year, and are named with the days that have passed', async () => {
    fakeSchedule({
      [DIRECTORY]: directoryOf(birthdayOf(5, 'นายทดลอง ใจเย็น', '12-02')),
      [DECEMBER]: answerWith([]),
      'GET /api/tasks?month=2031-12': answerWith([]),
    });
    const { unmount } = open();
    expect(await screen.findByText('วันที่ผ่านมาในเดือนนี้ (0 งาน และวันเกิด 1 คน)')).toBeInTheDocument();
    unmount();

    open('?month=2031-12');
    expect(await day('อังคาร 2 ธันวาคม 2574')).toHaveTextContent('นายทดลอง ใจเย็น');
  });

  it('of 29 February fall on the 28th in a year without one', async () => {
    fakeSchedule({
      [DIRECTORY]: directoryOf(birthdayOf(5, 'นายตัวอย่าง นำทาง', '02-29')),
      'GET /api/tasks?month=2027-02': answerWith([]),
      'GET /api/tasks?month=2028-02': answerWith([]),
    });
    const { unmount } = open('?month=2027-02');
    expect(await day('อาทิตย์ 28 กุมภาพันธ์ 2570')).toHaveTextContent('นายตัวอย่าง นำทาง');
    unmount();

    open('?month=2028-02');
    expect(await day('อังคาร 29 กุมภาพันธ์ 2571')).toHaveTextContent('นายตัวอย่าง นำทาง');
    expect(dayNames()).toHaveLength(1);
  });

  it.each(['show=tasks', 'show=mine', 'show=created', 'status=confirmed'])(
    'are left out with %s',
    async (filter) => {
      const mine = task('งานของฉันเอง', '2026-12-16', { assignees: [ME], creator: ME });
      fakeSchedule({ [DIRECTORY]: directoryOf(FRIEND), [DECEMBER]: answerWith([mine]) });
      open();
      await rowOf(FRIEND.name);
      cleanup();

      open(`?${filter}`);
      expect(await screen.findByText('พบ 1 งาน')).toBeInTheDocument();
      expect(screen.queryByText(FRIEND.name)).not.toBeInTheDocument();
    },
  );

  it('are searched by name', async () => {
    const user = userEvent.setup();
    fakeSchedule({
      [DIRECTORY]: directoryOf(FRIEND, birthdayOf(5, 'นายทดลอง ใจเย็น', '12-16')),
      [DECEMBER]: answerWith([task('ประชุม', '2026-12-16')]),
    });
    open();
    await rowOf(FRIEND.name);
    await user.type(screen.getByRole('searchbox'), 'ตัวแทน');

    expect(screen.getByText('พบ 0 งาน และวันเกิด 1 คน')).toBeInTheDocument();
    expect(screen.queryByText('นายทดลอง ใจเย็น')).not.toBeInTheDocument();
    expect(screen.queryByText('ไม่พบงานที่ตรงกับตัวกรอง')).not.toBeInTheDocument();
  });

  it('put no mark in the calendar, which tells of tasks', async () => {
    const user = userEvent.setup();
    fakeSchedule({ [DIRECTORY]: directoryOf(FRIEND), [DECEMBER]: answerWith([]) });
    open();
    await rowOf(FRIEND.name);
    await user.click(screen.getByRole('button', { name: 'เลือกวันจากปฏิทิน' }));

    expect(screen.getByRole('button', { name: /^พุธ 16 / })).toHaveAccessibleName(
      'พุธ 16 ธันวาคม 2569',
    );
  });

  it('do not hold back the tasks when they fail to load, and load again on request', async () => {
    const user = userEvent.setup();
    const api = fakeSchedule({
      [DIRECTORY]: noConnection,
      [DECEMBER]: answerWith([task('ยังเห็นงาน', '2026-12-16')]),
    });
    open();

    expect(await rowOf('ยังเห็นงาน')).toBeInTheDocument();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('โหลดวันเกิดไม่สำเร็จ');
    expect(alert).toHaveTextContent('ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง');

    api[DIRECTORY] = directoryOf(FRIEND);
    await user.click(screen.getByRole('button', { name: 'โหลดวันเกิดอีกครั้ง' }));
    expect(await rowOf(FRIEND.name)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    ['?month=2027-01', 'ไม่มีรายการในเดือนมกราคม 2570'],
    ['?month=2027-01&q=ตัวแทน', 'ไม่พบงานที่ตรงกับตัวกรอง'],
  ])('are waited for before %s says that it holds nothing', async (search, nothing) => {
    let answer: (response: Response) => void = () => {};
    const waiting = new Promise<Response>((resolve) => {
      answer = resolve;
    });
    fakeSchedule({ [DIRECTORY]: () => waiting, [JANUARY]: answerWith([]) });
    open(search);

    // Only the birthdays are still on their way.
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(2));
    await expect(
      screen.findByRole('heading', { name: nothing }, { timeout: 200 }),
    ).rejects.toThrow();
    expect(screen.getByText('กำลังโหลดตารางงาน')).toBeInTheDocument();

    answer(Response.json({ staff: [birthdayOf(4, FRIEND.name, '01-05')] }));
    expect(await rowOf(FRIEND.name)).toBeInTheDocument();
  });
});

describe('staying up to date', () => {
  const comeBack = () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  };

  it('loads again when someone comes back to the tab, with no button for it', async () => {
    const api = fakeSchedule({ [DECEMBER]: answerWith([task('เดิม', '2026-12-16')]) });
    open();
    await rowOf('เดิม');
    expect(screen.queryByRole('button', { name: /อัปเดต|โหลด/ })).not.toBeInTheDocument();

    api[DECEMBER] = answerWith([task('ใหม่', '2026-12-16')]);
    comeBack();

    expect(await rowOf('ใหม่')).toBeInTheDocument();
    expect(screen.queryByText('เดิม')).not.toBeInTheDocument();
  });

  it('keeps the Schedule and says that it may be old when loading again fails', async () => {
    const user = userEvent.setup();
    const api = fakeSchedule({ [DECEMBER]: answerWith([task('เดิม', '2026-12-16')]) });
    open();
    await rowOf('เดิม');

    api[DECEMBER] = noConnection;
    comeBack();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('ตารางงานด้านล่างอาจไม่ใช่ข้อมูลล่าสุด');
    expect(await rowOf('เดิม')).toBeInTheDocument();

    api[DECEMBER] = answerWith([task('ใหม่', '2026-12-16')]);
    await user.click(screen.getByRole('button', { name: 'โหลดตารางงานอีกครั้ง' }));
    expect(await rowOf('ใหม่')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('moves on to the new day when the tab was left open overnight', async () => {
    fakeSchedule({ [DECEMBER]: answerWith([task('วันที่สิบเจ็ด', '2026-12-17')]) });
    open();
    expect(await day(TOMORROW)).toBeInTheDocument();

    vi.setSystemTime(new Date('2026-12-16T23:00:00.000Z'));
    comeBack();

    expect(await day('วันนี้ พฤหัสบดี 17 ธันวาคม 2569')).toHaveTextContent('วันที่สิบเจ็ด');
    expect(dayNames()).toHaveLength(1);
  });
});

describe('when there is something to say about the whole month', () => {
  it('says that it holds more than it can show', async () => {
    fakeSchedule({ [DECEMBER]: answerWith([task('งานแรก', '2026-12-16')], { isCut: true }) });
    open();

    const note = await screen.findByRole('note');
    expect(note).toHaveTextContent('เดือนนี้มีงานมากจนแสดงไม่ครบ');
    expect(note).toHaveTextContent('ค้นหาหรือกรองไม่พบ');
    // An admin sees no more than this either.
    expect(note).not.toHaveTextContent('admin');
  });

  it('announces loading, and lets another month be chosen meanwhile', async () => {
    const user = userEvent.setup();
    fakeSchedule({ [DECEMBER]: () => new Promise(() => {}), [JANUARY]: answerWith([]) });
    open();

    expect(screen.getByText('กำลังโหลดตารางงาน')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'เดือนถัดไป' }));
    expect(
      await screen.findByRole('heading', { name: 'ไม่มีรายการในเดือนมกราคม 2570' }),
    ).toBeInTheDocument();
  });

  it.each([
    ['the connection fails', noConnection, 'ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง'],
    ['the server fails', errorAnswer(500, 'INTERNAL_SERVER_ERROR'), 'ถ้ายังไม่ได้ ให้แจ้ง admin'],
  ])('says why nothing loaded when %s, and loads again on request', async (_, failure, advice) => {
    const user = userEvent.setup();
    const api = fakeSchedule({ [DECEMBER]: failure });
    open();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('โหลดตารางงานไม่สำเร็จ');
    expect(alert).toHaveTextContent(advice);

    api[DECEMBER] = answerWith([task('กลับมาแล้ว', '2026-12-16')]);
    await user.click(screen.getByRole('button', { name: 'โหลดตารางงานอีกครั้ง' }));
    expect(await rowOf('กลับมาแล้ว')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });
});
