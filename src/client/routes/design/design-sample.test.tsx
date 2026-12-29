import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { filterButton, openFilters } from '@/test/filters';
import { renderWithProviders } from '@/test/render';
// The app loads this page on demand. Loaded here first, a busy machine cannot make a test time out.
import './design-sample';

describe('sample shell', () => {
  it('opens the menu, marks the current page and closes with Escape', async () => {
    const user = userEvent.setup();
    renderWithProviders(<App />, ['/design/staff']);

    const button = await screen.findByRole('button', { name: 'เมนู' });
    expect(button).toHaveAttribute('aria-expanded', 'false');

    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    const menu = screen.getByRole('navigation', { name: 'เมนูหลัก' });
    expect(within(menu).getByRole('link', { name: 'บุคลากร' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    await user.keyboard('{Escape}');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
  });

  it('closes the menu and moves focus to the new page when a link is followed', async () => {
    const user = userEvent.setup();
    renderWithProviders(<App />, ['/design/staff']);

    const button = await screen.findByRole('button', { name: 'เมนู' });
    await user.click(button);
    await user.click(screen.getByRole('link', { name: 'ข้อมูลของฉัน' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'ข้อมูลของฉัน' })).toBeVisible();
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('keeps focus on the page when its own menu link is chosen', async () => {
    const user = userEvent.setup();
    renderWithProviders(<App />, ['/design/staff']);

    await user.click(await screen.findByRole('button', { name: 'เมนู' }));
    await user.click(screen.getByRole('link', { name: 'บุคลากร' }));

    expect(screen.getByRole('main')).toHaveFocus();
  });
});

describe('sample bottom bar', () => {
  it('holds the pages used most, the main action and the menu button', async () => {
    renderWithProviders(<App />, ['/design/tasks']);

    const bar = await screen.findByRole('navigation', { name: 'เมนูลัด' });
    const names = Array.from(bar.querySelectorAll('a, button'), (item) => item.textContent);
    expect(names).toEqual(['ตารางงาน', 'ใบลา', 'เพิ่มงาน', 'ทำเนียบ', 'เมนู']);
    expect(within(bar).getByRole('link', { name: 'ตารางงาน' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('marks the main action while its own page is open', async () => {
    renderWithProviders(<App />, ['/design/new-task']);

    const bar = await screen.findByRole('navigation', { name: 'เมนูลัด' });
    expect(within(bar).getByRole('link', { name: 'เพิ่มงาน' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
});

describe('sample schedule', () => {
  it('shows only leave when leave is chosen', async () => {
    const user = userEvent.setup();
    renderWithProviders(<App />, ['/design/tasks']);

    expect(await screen.findByText('ประชุมประจำเดือน')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'วันลา' }));

    expect(screen.queryByText('ประชุมประจำเดือน')).not.toBeInTheDocument();
    expect(screen.getByText('นางตัวแทน ช่วยเหลือ')).toBeInTheDocument();
  });

  it('says in words that a task was cancelled', async () => {
    renderWithProviders(<App />, ['/design/tasks']);

    const task = (await screen.findByText('อบรมการใช้เครื่องวัดความดัน')).closest('li');
    expect(task).toHaveTextContent('ยกเลิก');
  });
});

describe('sample list', () => {
  it('narrows the people by search and says how many are left', async () => {
    const user = userEvent.setup();
    renderWithProviders(<App />, ['/design/staff']);

    await user.type(await screen.findByRole('searchbox', { name: 'ค้นหาบุคลากร' }), 'ex003');

    expect(screen.getByRole('status')).toHaveTextContent('พบ 1 คนที่ปฏิบัติงานอยู่');
    expect(screen.getByRole('link', { name: 'นายทดลอง ใจเย็น' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'นางตัวแทน ช่วยเหลือ' })).not.toBeInTheDocument();
  });

  it('offers a way back when nothing matches', async () => {
    const user = userEvent.setup();
    renderWithProviders(<App />, ['/design/staff']);

    await user.type(await screen.findByRole('searchbox', { name: 'ค้นหาบุคลากร' }), 'ไม่มีคนนี้');
    expect(screen.getByRole('heading', { name: 'ไม่พบบุคลากรที่ตรงกับตัวกรอง' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'ล้างตัวกรอง' }));
    expect(screen.getByRole('link', { name: 'นางตัวแทน ช่วยเหลือ' })).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'ค้นหาบุคลากร' })).toHaveFocus();
  });

  it('shows someone who has left only under their own status', async () => {
    const user = userEvent.setup();
    renderWithProviders(<App />, ['/design/staff']);

    await openFilters(user);
    expect(screen.queryByRole('link', { name: 'นายจำลอง ย้ายแล้ว' })).not.toBeInTheDocument();

    await user.selectOptions(screen.getByRole('combobox', { name: 'สถานะ' }), 'ไม่ปฏิบัติงาน');
    expect(screen.getByRole('link', { name: 'นายจำลอง ย้ายแล้ว' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/^พบ 1 คน$/);
  });

  it('closes the menu with Escape before the filters behind it', async () => {
    const user = userEvent.setup();
    renderWithProviders(<App />, ['/design/staff']);

    const filters = await filterButton();
    await user.click(filters);
    const menu = screen.getByRole('button', { name: 'เมนู' });
    await user.click(menu);

    await user.keyboard('{Escape}');
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    expect(menu).toHaveFocus();
    expect(filters).toHaveAttribute('aria-expanded', 'true');

    await user.keyboard('{Escape}');
    expect(filters).toHaveAttribute('aria-expanded', 'false');
    expect(filters).toHaveFocus();
  });

  it('announces loading', async () => {
    renderWithProviders(<App />, ['/design/staff?state=loading']);

    expect(await screen.findByText('กำลังโหลดรายชื่อบุคลากร')).toBeInTheDocument();
  });

  it('says why loading failed and loads again on request', async () => {
    const user = userEvent.setup();
    renderWithProviders(<App />, ['/design/staff?state=error']);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('โหลดรายชื่อบุคลากรไม่สำเร็จ');
    expect(alert).toHaveTextContent('ตรวจสัญญาณอินเทอร์เน็ต');

    await user.click(screen.getByRole('button', { name: 'โหลดรายชื่ออีกครั้ง' }));
    expect(screen.getByRole('link', { name: 'นางตัวแทน ช่วยเหลือ' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('invites the first entry when there is nobody yet', async () => {
    renderWithProviders(<App />, ['/design/staff?state=empty']);

    expect(await screen.findByRole('heading', { name: 'ยังไม่มีบุคลากรในระบบ' })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'เพิ่มบุคลากร' })).toHaveLength(1);
  });
});

describe('sample form', () => {
  it('names each problem beside its field and moves focus to the first', async () => {
    const user = userEvent.setup();
    renderWithProviders(<App />, ['/design/staff/new']);

    await user.click(await screen.findByRole('button', { name: 'บันทึกบุคลากร' }));

    expect(screen.getByRole('alert')).toHaveTextContent('ยังบันทึกบุคลากรไม่ได้');
    const code = screen.getByRole('textbox', { name: 'รหัสบุคลากร' });
    expect(code).toHaveFocus();
    expect(code).toBeInvalid();
    expect(code).toHaveAccessibleDescription(/กรอกรหัสบุคลากร/);
    expect(screen.getByRole('textbox', { name: 'ชื่อและนามสกุล' })).toHaveAccessibleDescription(
      'กรอกชื่อและนามสกุล',
    );
  });

  it('groups the three parts of a birth date under one name', async () => {
    renderWithProviders(<App />, ['/design/staff/new']);

    const birthDate = await screen.findByRole('group', { name: /วันเกิด/ });
    expect(within(birthDate).getByText('วันที่')).toBeVisible();
    expect(within(birthDate).getByRole('textbox', { name: 'วันที่' })).toBeInTheDocument();
    expect(within(birthDate).getByRole('combobox', { name: 'เดือน' })).toBeInTheDocument();
    expect(within(birthDate).getByRole('textbox', { name: 'ปี พ.ศ.' })).toBeInTheDocument();
  });

  it('says what was saved and moves focus to it', async () => {
    const user = userEvent.setup();
    renderWithProviders(<App />, ['/design/staff/new']);

    await user.type(await screen.findByRole('textbox', { name: 'รหัสบุคลากร' }), 'EX007');
    await user.type(screen.getByRole('textbox', { name: 'ชื่อและนามสกุล' }), 'ทดสอบ บันทึกแล้ว');
    await user.type(screen.getByRole('textbox', { name: 'ตำแหน่งจริง' }), 'นักวิชาการสาธารณสุข');
    await user.click(screen.getByRole('button', { name: 'บันทึกบุคลากร' }));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('บันทึก ทดสอบ บันทึกแล้ว แล้ว');
    expect(screen.getByRole('status')).toHaveFocus();
  });
});

describe('sample sign-in', () => {
  it('says who may sign in and offers one way to do it', async () => {
    renderWithProviders(<App />, ['/design/sign-in']);

    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('SongHealth Office');
    expect(screen.getByText(/ส่วนนี้สำหรับบุคลากร/)).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'เข้าใช้ด้วย LINE' })).toBeInTheDocument();
  });
});
