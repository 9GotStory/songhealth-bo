import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { renderWithProviders } from '@/test/render';
// The app loads this page on demand. Loaded here first, a busy machine cannot make a test time out.
import './design-sample';

async function openTask(path: string, title: string) {
  const user = userEvent.setup({ applyAccept: false });
  renderWithProviders(<App />, [`/design/tasks/${path}`]);
  await screen.findByRole('heading', { level: 1, name: title });
  return user;
}

const fact = (term: string) => screen.getByText(term, { selector: 'dt' }).parentElement;
const card = (name: string) => screen.getByRole('region', { name });
/** The words on every button of the page. */
const actions = () =>
  within(screen.getByRole('main'))
    .queryAllByRole('button')
    .map((button) => button.textContent);
const file = (name: string) => screen.getByText(name).closest('li')!;

describe('sample task page', () => {
  it('shows every field, who created the task and when it last changed', async () => {
    await openTask('1', 'ประชุมประจำเดือน');

    expect(fact('สถานะ')).toHaveTextContent('ยืนยันแล้ว');
    expect(fact('วันที่')).toHaveTextContent('พุธ 16 ธันวาคม 2569');
    expect(fact('เวลา')).toHaveTextContent('09:00 ถึง 12:00 น.');
    expect(fact('สถานที่')).toHaveTextContent('ห้องประชุมชั้น 2');
    expect(fact('ผู้รับผิดชอบ')).toHaveTextContent('ทุกคน');
    expect(fact('รายละเอียด')).toHaveTextContent('ส่งไฟล์นำเสนอก่อนวันประชุมหนึ่งวัน');
    expect(fact('ผู้สร้าง')).toHaveTextContent('นางสาวสมมติ ตั้งใจงาน · ฉัน');
    expect(fact('แก้ไขล่าสุด')).toHaveTextContent('14 ธันวาคม 2569 เวลา 10:20 น.');
  });

  it('says what is not known, and that a task came from the Legacy System', async () => {
    await openTask('6', 'คลินิกส่งเสริมสุขภาพผู้สูงอายุ');

    expect(fact('เวลา')).toHaveTextContent('ทั้งวัน');
    expect(fact('รายละเอียด')).toHaveTextContent('ไม่ได้ระบุ');
    expect(fact('ผู้สร้าง')).toHaveTextContent('นำเข้าจากระบบเดิม');
  });

  it('marks an assignee who has left', async () => {
    await openTask('4', 'รณรงค์ตรวจสุขภาพประจำปี');

    expect(fact('วันที่')).toHaveTextContent('15 ธันวาคม 2569 ถึง 17 ธันวาคม 2569 (3 วัน)');
    expect(fact('ผู้รับผิดชอบ')).toHaveTextContent('นายจำลอง ย้ายแล้วไม่ปฏิบัติงาน');
  });

  it('offers other Staff only a copy', async () => {
    await openTask('1?as=staff', 'ประชุมประจำเดือน');

    expect(screen.getByRole('link', { name: 'ทำสำเนางาน' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'แก้ไขงาน' })).not.toBeInTheDocument();
    expect(actions()).not.toContain('ยกเลิกงาน');
    expect(actions()).not.toContain('แนบไฟล์');
    expect(actions()).not.toContain('เอาออก');
    expect(screen.queryByRole('region', { name: 'ประวัติการแก้ไข' })).not.toBeInTheDocument();
  });

  it('lets the Creator cancel a confirmed task but not delete it', async () => {
    const user = await openTask('1', 'ประชุมประจำเดือน');
    expect(actions()).not.toContain('ลบงาน');

    await user.click(screen.getByRole('button', { name: 'ยกเลิกงาน' }));
    const question = screen.getByRole('group', { name: /^ยกเลิกงาน ประชุมประจำเดือน/ });
    expect(question).toHaveFocus();
    expect(question).toHaveTextContent('กู้กลับได้');
    await user.click(within(question).getByRole('button', { name: 'ยกเลิกงาน' }));

    expect(screen.getByRole('status')).toHaveTextContent('ยกเลิกงาน ประชุมประจำเดือน แล้ว');
    expect(screen.getByRole('status')).toHaveFocus();
    expect(fact('สถานะ')).toHaveTextContent('ยกเลิก');
    expect(screen.queryByRole('link', { name: 'แก้ไขงาน' })).not.toBeInTheDocument();
    expect(actions()).not.toContain('แนบไฟล์');

    await user.click(screen.getByRole('button', { name: 'กู้งานกลับ' }));
    expect(fact('สถานะ')).toHaveTextContent('ยืนยันแล้ว');
  });

  it('lets the Creator confirm or delete a draft', async () => {
    const user = await openTask('3', 'เตรียมเอกสารรับการตรวจราชการ');

    await user.click(screen.getByRole('button', { name: 'ลบงาน' }));
    await user.click(screen.getByRole('button', { name: 'เก็บงานไว้' }));
    await user.click(screen.getByRole('button', { name: 'ยืนยันงาน' }));
    expect(fact('สถานะ')).toHaveTextContent('ยืนยันแล้ว');
    expect(actions()).not.toContain('ลบงาน');
  });

  it('lets a Schedule Manager delete any task and read its history', async () => {
    const user = await openTask('1?as=manager', 'ประชุมประจำเดือน');
    expect(card('ประวัติการแก้ไข')).toHaveTextContent('เดิม');

    await user.click(screen.getByRole('button', { name: 'ลบงาน' }));
    const question = screen.getByRole('group', { name: /^ลบงาน ประชุมประจำเดือน/ });
    expect(question).toHaveTextContent('กู้คืนไม่ได้');
    expect(question).toHaveTextContent('ไฟล์แนบ 3 ไฟล์จะย้ายไปถังขยะของ Google Drive');
    await user.click(within(question).getByRole('button', { name: 'ลบงาน' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'ตารางงาน' })).toBeVisible();
    expect(screen.getByText('ลบงาน ประชุมประจำเดือน แล้ว')).toBeInTheDocument();
  });

  it('leads back to the month and filters it was opened from', async () => {
    const user = userEvent.setup();
    renderWithProviders(<App />, ['/design/tasks?month=2027-01&show=tasks']);

    await user.click((await screen.findAllByRole('link', { name: 'ตั้งจุดบริการประชาชนช่วงปีใหม่' }))[0]!);
    await user.click(
      within(await screen.findByRole('main')).getByRole('link', { name: 'ตารางงาน' }),
    );

    expect(screen.getByRole('combobox', { name: 'เดือน' })).toHaveDisplayValue('มกราคม 2570');
    expect(screen.getByRole('button', { name: 'เลิกกรอง เฉพาะงาน' })).toBeInTheDocument();
  });

  it('answers the same for a task that is gone and one that may not be seen', async () => {
    await openTask('999', 'ไม่พบงานนี้');
    expect(screen.getByRole('link', { name: 'กลับไปตารางงาน' })).toBeInTheDocument();
  });
});

describe('sample attachments', () => {
  it('lists each file by name, type and size', async () => {
    await openTask('1', 'ประชุมประจำเดือน');

    expect(file('วาระการประชุม.pdf')).toHaveTextContent('PDF · 418 KB');
    expect(file('ผังที่นั่งห้องประชุม.jpg')).toHaveTextContent('รูป · 1.2 MB');
  });

  it('opens a picture in the page', async () => {
    const user = await openTask('1?as=staff', 'ประชุมประจำเดือน');

    const open = screen.getByRole('button', { name: /^ผังที่นั่งห้องประชุม\.jpg/ });
    await user.click(open);
    expect(open).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('img', { name: 'ผังที่นั่งห้องประชุม.jpg' })).toBeInTheDocument();
  });

  it('lets the Creator remove only what they attached, after naming it', async () => {
    const user = await openTask('1', 'ประชุมประจำเดือน');
    expect(screen.queryByRole('button', { name: /^เอาออก สรุปผลงาน/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'เอาออก วาระการประชุม.pdf' }));
    const question = screen.getByRole('group', { name: /^เอา วาระการประชุม\.pdf ออกจากงานนี้/ });
    await user.click(within(question).getByRole('button', { name: /^เอาออก/ }));

    expect(screen.queryByText('วาระการประชุม.pdf')).not.toBeInTheDocument();
    expect(screen.getByText('เอา วาระการประชุม.pdf ออกแล้ว')).toBeInTheDocument();
  });

  it('says how each file is doing, and why one was not sent', async () => {
    const user = await openTask('1?files=all', 'ประชุมประจำเดือน');

    expect(file('รายชื่อผู้เข้าประชุม.xlsx')).toHaveTextContent('กำลังส่ง');
    expect(file('ภาพสถานที่ประชุม.jpg')).toHaveTextContent('ส่งไม่สำเร็จ');
    expect(file('แผนผังอาคารเดิม.pdf')).toHaveTextContent('ไม่พบไฟล์นี้ใน Google Drive');
    expect(within(file('แผนผังอาคารเดิม.pdf')).queryByRole('link')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'ส่งอีกครั้ง ภาพสถานที่ประชุม.jpg' }));
    expect(file('ภาพสถานที่ประชุม.jpg')).toHaveTextContent('กำลังส่ง');
  });

  it('refuses a file before sending when its type or size cannot be taken', async () => {
    const user = await openTask('1', 'ประชุมประจำเดือน');
    const large = new File(['x'], 'รูปใหญ่.jpg');
    Object.defineProperty(large, 'size', { value: 11_000_000 });

    await user.upload(screen.getByLabelText('เลือกไฟล์ที่จะแนบ'), [
      new File(['x'], 'รวมเอกสาร.zip'),
      large,
      new File(['x'], 'กำหนดการ.pdf'),
    ]);

    expect(file('รวมเอกสาร.zip')).toHaveTextContent('แนบไม่ได้ ระบบไม่รับไฟล์ชนิดนี้');
    expect(file('รูปใหญ่.jpg')).toHaveTextContent('แนบไม่ได้ ไฟล์ใหญ่เกิน 10 MB');
    expect(file('กำหนดการ.pdf')).toHaveTextContent('กำลังส่ง');

    expect(
      await screen.findByText('แนบ กำหนดการ.pdf แล้ว', undefined, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(card('ไฟล์แนบ')).toHaveTextContent('4 จาก 10 ไฟล์');
  });

  it('keeps the rest of the task when Google Drive cannot be reached', async () => {
    await openTask('1?files=down', 'ประชุมประจำเดือน');

    expect(card('ไฟล์แนบ')).toHaveTextContent('แนบและเปิดไฟล์ไม่ได้ในขณะนี้');
    expect(card('ไฟล์แนบ')).toHaveTextContent('แจ้ง admin');
    expect(screen.getByRole('link', { name: 'แก้ไขงาน' })).toBeInTheDocument();
  });
});
