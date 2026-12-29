import type { StaffDirectoryEntry } from '@shared/schemas/staff';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { errorAnswer, fakeApi, noConnection } from '@/test/api';
import { openFilters } from '@/test/filters';
import { renderWithProviders } from '@/test/render';
import { DirectoryPage } from './directory-page';

afterEach(() => {
  vi.restoreAllMocks();
});

const head: StaffDirectoryEntry = {
  id: 1,
  name: 'นายตัวอย่าง นำทาง',
  departmentId: null,
  department: null,
  position: 'นักวิชาการสาธารณสุขชำนาญการพิเศษ',
  assignedPositions: ['สาธารณสุขอำเภอ', 'กรรมการ'],
  birthday: '01-15',
};
const officer: StaffDirectoryEntry = {
  id: 2,
  name: 'นางสาวสมมติ ตั้งใจงาน',
  departmentId: 12,
  department: 'กลุ่มงานส่งเสริมสุขภาพ',
  position: 'นักวิชาการสาธารณสุข',
  assignedPositions: [],
  birthday: null,
};
const clerk: StaffDirectoryEntry = {
  id: 4,
  name: 'นางตัวแทน ช่วยเหลือ',
  departmentId: 11,
  department: 'กลุ่มงานบริหารทั่วไป',
  position: 'เจ้าพนักงานธุรการ',
  assignedPositions: ['เลขานุการ'],
  birthday: '02-29',
};

const answerWith = (staff: StaffDirectoryEntry[]) => () => Response.json({ staff });
const everyone = answerWith([head, officer, clerk]);

function Address() {
  const { pathname, search } = useLocation();
  return <output aria-label="ที่อยู่">{decodeURIComponent(pathname + search)}</output>;
}

const open = (filters = '') =>
  renderWithProviders(
    <>
      <DirectoryPage />
      <Address />
    </>,
    [`/directory${filters}`],
  );

const address = () => screen.getByRole('status', { name: 'ที่อยู่' }).textContent;
const names = () => screen.queryAllByRole('heading', { level: 2 }).map((row) => row.textContent);
const rowOf = async (name: string) =>
  (await screen.findByRole('heading', { level: 2, name })).closest('li')!;
const searchBox = () => screen.findByRole('searchbox', { name: 'ค้นหาบุคลากร' });

describe('DirectoryPage', () => {
  it('shows where each person works, every position they hold and their birthday', async () => {
    fakeApi({ 'GET /api/staff/directory': everyone });
    open();

    const row = await rowOf('นายตัวอย่าง นำทาง');
    expect(row).toHaveTextContent('ไม่สังกัดกลุ่มงาน');
    expect(row).toHaveTextContent('นักวิชาการสาธารณสุขชำนาญการพิเศษ');
    expect(row).toHaveTextContent('ตำแหน่งที่ได้รับมอบหมาย: สาธารณสุขอำเภอ, กรรมการ');
    expect(row).toHaveTextContent('วันเกิด 15 มกราคม');
    expect(await rowOf('นางตัวแทน ช่วยเหลือ')).toHaveTextContent('วันเกิด 29 กุมภาพันธ์');
    expect(names()).toEqual(['นายตัวอย่าง นำทาง', 'นางสาวสมมติ ตั้งใจงาน', 'นางตัวแทน ช่วยเหลือ']);
    expect(screen.getByText('พบ 3 คน')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'ทำเนียบบุคลากร' })).toBeInTheDocument();
  });

  it.each([
    ['part of a name', 'ตั้งใจ', 'นางสาวสมมติ ตั้งใจงาน'],
    ['a position', ' ธุรการ ', 'นางตัวแทน ช่วยเหลือ'],
    ['an Assigned Position', 'สาธารณสุขอำเภอ', 'นายตัวอย่าง นำทาง'],
  ])('is searched by %s', async (_what, words, name) => {
    const user = userEvent.setup();
    fakeApi({ 'GET /api/staff/directory': everyone });
    open();

    await user.type(await searchBox(), words);
    expect(names()).toEqual([name]);
    expect(screen.getByText('พบ 1 คน')).toBeInTheDocument();
  });

  it('is narrowed by the departments that people belong to, in the order they come', async () => {
    const user = userEvent.setup();
    const colleague = { ...officer, id: 3, name: 'นายทดลอง ใจเย็น' };
    fakeApi({ 'GET /api/staff/directory': answerWith([head, officer, colleague, clerk]) });
    open();

    await openFilters(user);
    const department = screen.getByRole('combobox', { name: 'กลุ่มงาน' });
    expect([...department.children].map((option) => option.textContent)).toEqual([
      'ทุกกลุ่มงาน',
      'กลุ่มงานส่งเสริมสุขภาพ',
      'กลุ่มงานบริหารทั่วไป',
      'ไม่สังกัดกลุ่มงาน',
    ]);

    await user.selectOptions(department, 'กลุ่มงานส่งเสริมสุขภาพ');
    expect(names()).toEqual(['นางสาวสมมติ ตั้งใจงาน', 'นายทดลอง ใจเย็น']);
    expect(address()).toBe('/directory?department=12');
    // Everyone in the directory works here, so the count does not say it.
    expect(screen.getByText('พบ 2 คน')).toBeInTheDocument();
  });

  it('offers a way back when nothing matches', async () => {
    const user = userEvent.setup();
    fakeApi({ 'GET /api/staff/directory': everyone });
    open('?q=ไม่มีใคร');

    expect(
      await screen.findByRole('heading', { name: 'ไม่พบบุคลากรที่ตรงกับตัวกรอง' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'ล้างตัวกรอง' }));

    expect(names()).toHaveLength(3);
    expect(address()).toBe('/directory');
    expect(await searchBox()).toHaveFocus();
  });

  it('says so when it holds nobody yet, with nothing to search', async () => {
    fakeApi({ 'GET /api/staff/directory': answerWith([]) });
    open();

    expect(await screen.findByRole('heading', { name: 'ยังไม่มีบุคลากรในทำเนียบ' })).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
  });

  it('announces loading', () => {
    fakeApi({ 'GET /api/staff/directory': () => new Promise(() => {}) });
    open();

    expect(screen.getByText('กำลังโหลดทำเนียบบุคลากร')).toBeInTheDocument();
  });

  it.each([
    ['the connection fails', noConnection, 'ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง'],
    ['the server fails', errorAnswer(500, 'INTERNAL_SERVER_ERROR'), 'ถ้ายังไม่ได้ ให้แจ้ง admin'],
  ])('says why nothing loaded when %s, and loads again on request', async (_, failure, advice) => {
    const user = userEvent.setup();
    const api = fakeApi({ 'GET /api/staff/directory': failure });
    open();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('โหลดทำเนียบบุคลากรไม่สำเร็จ');
    expect(alert).toHaveTextContent(advice);

    api['GET /api/staff/directory'] = everyone;
    await user.click(screen.getByRole('button', { name: 'โหลดทำเนียบอีกครั้ง' }));
    expect(await rowOf('นายตัวอย่าง นำทาง')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
