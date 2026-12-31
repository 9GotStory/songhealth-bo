import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { renderWithProviders } from '@/test/render';
// The app loads this page on demand. Loaded here first, a busy machine cannot make a test time out.
import './design-sample';

async function openForm(path = 'new-task', title = 'เพิ่มงาน') {
  const user = userEvent.setup();
  renderWithProviders(<App />, [`/design/${path}`]);
  await screen.findByRole('heading', { level: 1, name: title });
  return user;
}

type User = Awaited<ReturnType<typeof openForm>>;

const field = (name: string) => screen.getByRole('textbox', { name: new RegExp(`^${name}`) });
const dateButton = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });
const chosen = () =>
  within(screen.getByRole('list', { name: 'ผู้รับผิดชอบที่เลือก' }))
    .getAllByRole('listitem')
    .map((row) => row.querySelector('p')?.textContent);

const sheetIsGone = () =>
  waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

async function pickDate(user: User, name: string, day: RegExp) {
  await user.click(dateButton(name));
  await user.click(within(screen.getByRole('grid')).getByRole('button', { name: day }));
  await sheetIsGone();
}

describe('sample task form', () => {
  it('needs only a title and a start date, and names what is missing', async () => {
    const user = await openForm();
    await user.click(screen.getByRole('button', { name: 'บันทึกและยืนยัน' }));

    expect(screen.getByRole('alert')).toHaveTextContent('ยังบันทึกงานไม่ได้');
    expect(field('ชื่องาน')).toHaveFocus();
    expect(field('ชื่องาน')).toHaveAccessibleDescription('กรอกชื่องาน');
    expect(dateButton('วันเริ่ม')).toHaveAccessibleDescription('เลือกวันเริ่ม');

    await user.type(field('ชื่องาน'), 'ประชุมทีม');
    await pickDate(user, 'วันเริ่ม', /^ศุกร์ 18 /);
    await user.click(screen.getByRole('button', { name: 'บันทึกและยืนยัน' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'ประชุมทีม' })).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('บันทึกและยืนยันงาน ประชุมทีม แล้ว');
    expect(screen.getByText('ศุกร์ 18 ธันวาคม 2569')).toBeInTheDocument();
  });

  it('saves a draft with the other button', async () => {
    const user = await openForm();
    await user.type(field('ชื่องาน'), 'ประชุมทีม');
    await pickDate(user, 'วันเริ่ม', /^ศุกร์ 18 /);
    await user.click(screen.getByRole('button', { name: 'บันทึกเป็นร่าง' }));

    expect(await screen.findByRole('status')).toHaveTextContent('บันทึกร่างงาน ประชุมทีม แล้ว');
    expect(screen.getByText('ร่าง')).toBeInTheDocument();
  });

  it('chooses a date from its own calendar in the Buddhist Era', async () => {
    const user = await openForm();
    const start = dateButton('วันเริ่ม');
    expect(start).toHaveAccessibleName('วันเริ่ม ยังไม่เลือก');

    await user.click(start);
    expect(screen.getByRole('grid', { name: 'ธันวาคม 2569' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'เดือนถัดไป' }));
    await user.click(screen.getByRole('button', { name: /^จันทร์ 4 มกราคม 2570/ }));

    await sheetIsGone();
    expect(start).toHaveAccessibleName('วันเริ่ม จันทร์ 4 มกราคม 2570');
    expect(start).toHaveFocus();

    await user.click(start);
    await user.keyboard('{Escape}');
    await sheetIsGone();
    expect(start).toHaveFocus();
  });

  it('lists Staff in the order of the directory', async () => {
    await openForm();

    expect(
      screen
        .getAllByRole('checkbox')
        .map((box) => box.closest('label')?.textContent?.split(' ')[0]),
    ).toEqual(['นายตัวอย่าง', 'นางตัวแทน', 'นางสาวแบบร่าง', 'นางสาวสมมติ', 'นายทดลอง']);
  });

  it('suggests the places of confirmed tasks, the most used first', async () => {
    await openForm();

    const places = [...document.querySelectorAll('datalist option')].map((option) =>
      option.getAttribute('value'),
    );
    expect(places[0]).toBe('โรงพยาบาลส่งเสริมสุขภาพตำบลสมมติ');
    expect(places).not.toContain('ศาลาตัวอย่าง');
  });

  it('says when the date has passed, and still saves', async () => {
    const user = await openForm();
    await user.type(field('ชื่องาน'), 'ประชุมย้อนหลัง');
    await pickDate(user, 'วันเริ่ม', /^อังคาร 8 /);
    expect(screen.getByText('วันที่นี้ผ่านไปแล้ว งานจะบันทึกเป็นงานย้อนหลัง')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'บันทึกและยืนยัน' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'ประชุมย้อนหลัง' })).toBeVisible();
  });

  it('does not call a task past while it still runs', async () => {
    await openForm('tasks/4/edit', 'แก้ไขงาน');

    expect(dateButton('วันเริ่ม')).toHaveAccessibleName('วันเริ่ม อังคาร 15 ธันวาคม 2569');
    expect(screen.queryByText(/ผ่านไปแล้ว/)).not.toBeInTheDocument();
  });

  it('takes a time in 24 hours however it is typed', async () => {
    const user = await openForm();
    await user.type(field('เวลาเริ่ม'), '930');
    await user.type(field('เวลาสิ้นสุด'), '13.5');
    await user.tab();
    expect(field('เวลาเริ่ม')).toHaveValue('09:30');

    await user.click(screen.getByRole('button', { name: 'บันทึกและยืนยัน' }));
    expect(field('เวลาสิ้นสุด')).toHaveAccessibleDescription(/กรอกเวลาแบบ 24 ชั่วโมง เช่น 09:00/);
    expect(field('เวลาสิ้นสุด')).toHaveValue('13.5');
  });

  it('refuses an end that does not come after the start', async () => {
    const user = await openForm();
    await pickDate(user, 'วันเริ่ม', /^ศุกร์ 18 /);
    await pickDate(user, 'วันสิ้นสุด', /^พฤหัสบดี 17 /);
    await user.type(field('เวลาเริ่ม'), '1300');
    await user.type(field('เวลาสิ้นสุด'), '1200');
    await user.click(screen.getByRole('button', { name: 'บันทึกและยืนยัน' }));

    expect(dateButton('วันสิ้นสุด')).toHaveAccessibleDescription(/วันสิ้นสุดต้องไม่อยู่ก่อนวันเริ่ม/);
    expect(field('เวลาสิ้นสุด')).toHaveAccessibleDescription(/เวลาสิ้นสุดต้องอยู่หลังเวลาเริ่ม/);

    await user.click(screen.getByRole('button', { name: 'ล้างวันสิ้นสุด' }));
    expect(dateButton('วันสิ้นสุด')).toHaveAccessibleName('วันสิ้นสุด ยังไม่เลือก');
  });

  it('keeps assignees in the order they were ticked, and lets that change', async () => {
    const user = await openForm();
    await user.click(screen.getByRole('checkbox', { name: /^นางตัวแทน ช่วยเหลือ/ }));
    await user.click(screen.getByRole('checkbox', { name: /^นายตัวอย่าง นำทาง/ }));
    await user.click(screen.getByRole('checkbox', { name: /^นายทดลอง ใจเย็น/ }));
    expect(chosen()).toEqual(['นางตัวแทน ช่วยเหลือ', 'นายตัวอย่าง นำทาง', 'นายทดลอง ใจเย็น']);

    await user.click(screen.getByRole('button', { name: 'เลื่อน นายทดลอง ใจเย็น ขึ้น' }));
    expect(chosen()).toEqual(['นางตัวแทน ช่วยเหลือ', 'นายทดลอง ใจเย็น', 'นายตัวอย่าง นำทาง']);
    expect(screen.getByRole('button', { name: 'เลื่อน นายทดลอง ใจเย็น ขึ้น' })).toHaveFocus();
    expect(screen.getByText('นายทดลอง ใจเย็น อยู่ลำดับที่ 2 จาก 3')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'เลื่อน นายทดลอง ใจเย็น ขึ้น' }));
    expect(screen.getByRole('button', { name: 'เลื่อน นายทดลอง ใจเย็น ลง' })).toHaveFocus();
  });

  it('takes everyone in place of a list', async () => {
    const user = await openForm();
    await user.click(screen.getByRole('radio', { name: 'ทุกคน' }));
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('keeps an assignee who has left until taken out, and then for good', async () => {
    const user = await openForm('tasks/4/edit', 'แก้ไขงาน');
    expect(chosen()).toEqual(['นางตัวแทน ช่วยเหลือ', 'นายจำลอง ย้ายแล้ว']);
    expect(screen.queryByRole('checkbox', { name: /^นายจำลอง/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'เอา นายจำลอง ย้ายแล้ว ออก' }));
    expect(chosen()).toEqual(['นางตัวแทน ช่วยเหลือ']);
  });

  it('has one save button for a task that is already confirmed', async () => {
    await openForm('tasks/4/edit', 'แก้ไขงาน');
    expect(screen.getByRole('button', { name: 'บันทึกงาน' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'บันทึกเป็นร่าง' })).not.toBeInTheDocument();
  });

  it('copies everything but the dates, the files and whoever has left', async () => {
    await openForm('new-task?copy=4');

    expect(field('ชื่องาน')).toHaveValue('รณรงค์ตรวจสุขภาพประจำปี');
    expect(field('เวลาเริ่ม')).toHaveValue('08:30');
    expect(dateButton('วันเริ่ม')).toHaveAccessibleName('วันเริ่ม ยังไม่เลือก');
    expect(chosen()).toEqual(['นางตัวแทน ช่วยเหลือ']);
  });
});
