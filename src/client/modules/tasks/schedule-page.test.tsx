import type { MonthSchedule, Task } from '@shared/schemas/tasks';
import { focusManager } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorAnswer, fakeApi, noConnection } from '@/test/api';
import { renderWithProviders } from '@/test/render';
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
const task = (title: string, startDate: string, values: Partial<Task> = {}): Task => ({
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
  ...values,
});

const answerWith =
  (tasks: Task[], { isCut = false }: Partial<MonthSchedule> = {}) =>
  () =>
    Response.json({ tasks, isCut });

const DECEMBER = 'GET /api/tasks?month=2026-12';
const JANUARY = 'GET /api/tasks?month=2027-01';

function Address() {
  const { pathname, search } = useLocation();
  return <output aria-label="ที่อยู่">{pathname + search}</output>;
}

const open = (search = '') =>
  renderWithProviders(
    <>
      <SchedulePage viewerId={ME.id} />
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
    fakeApi({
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
    fakeApi({ [DECEMBER]: answerWith([task('อีกหลายวัน', '2026-12-21')]) });
    open();

    expect(await day(TODAY)).toHaveTextContent('วันนี้ไม่มีงาน');
    expect(dayNames()).toEqual([TODAY, 'จันทร์ 21 ธันวาคม 2569']);
  });

  it('folds the days that have passed, and shows them on request', async () => {
    const user = userEvent.setup();
    fakeApi({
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
    fakeApi({ [DECEMBER]: answerWith([]) });
    open();

    await day(TODAY);
    expect(screen.queryByText(/^วันที่ผ่านมา/)).not.toBeInTheDocument();
  });
});

describe('a day', () => {
  it('goes by start time, then whole days, and by title when those are the same', async () => {
    fakeApi({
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
    fakeApi({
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
    fakeApi({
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
    fakeApi({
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

  it('says in words that it is a draft or cancelled, and nothing when confirmed', async () => {
    fakeApi({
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
    fakeApi({ [DECEMBER]: answerWith([timed, cancelled]) });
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
    fakeApi({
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
    fakeApi({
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
    fakeApi({ [DECEMBER]: answerWith([]) });
    open('?month=2026-13');

    expect(await day(TODAY)).toBeInTheDocument();
  });
});

describe('staying up to date', () => {
  const comeBack = () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  };

  it('loads again when someone comes back to the tab, with no button for it', async () => {
    const api = fakeApi({ [DECEMBER]: answerWith([task('เดิม', '2026-12-16')]) });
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
    const api = fakeApi({ [DECEMBER]: answerWith([task('เดิม', '2026-12-16')]) });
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
    fakeApi({ [DECEMBER]: answerWith([task('วันที่สิบเจ็ด', '2026-12-17')]) });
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
    fakeApi({ [DECEMBER]: answerWith([task('งานแรก', '2026-12-16')], { isCut: true }) });
    open();

    const note = await screen.findByRole('note');
    expect(note).toHaveTextContent('เดือนนี้มีงานมากจนแสดงไม่ครบ');
    // An admin sees no more than this either.
    expect(note).not.toHaveTextContent('admin');
  });

  it('announces loading, and lets another month be chosen meanwhile', async () => {
    const user = userEvent.setup();
    fakeApi({ [DECEMBER]: () => new Promise(() => {}), [JANUARY]: answerWith([]) });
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
    const api = fakeApi({ [DECEMBER]: failure });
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
