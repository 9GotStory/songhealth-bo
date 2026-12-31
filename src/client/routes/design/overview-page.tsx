import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router';
import { Notice } from '@/components/notice';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

const SAMPLES = [
  { to: '/design/sign-in', label: 'หน้าเข้าใช้' },
  { to: '/design/staff', label: 'หน้ารายการ' },
  { to: '/design/staff?state=empty', label: 'หน้ารายการ ยังไม่มีข้อมูล' },
  { to: '/design/staff?state=loading', label: 'หน้ารายการ กำลังโหลด' },
  { to: '/design/staff?state=error', label: 'หน้ารายการ โหลดไม่สำเร็จ' },
  { to: '/design/staff/new', label: 'แบบฟอร์ม' },
  { to: '/design/me', label: 'หน้าข้อมูล' },
];

const COLOURS = [
  { className: 'bg-brand-dark', name: 'brand-dark', use: 'ปุ่มหลัก หัวข้อ' },
  { className: 'bg-brand-primary', name: 'brand-primary', use: 'ไอคอน กรอบโฟกัส' },
  { className: 'bg-accent-warm', name: 'accent-warm', use: 'สถานะที่ต้องทำต่อ' },
  { className: 'bg-surface-soft', name: 'surface-soft', use: 'เมนูหน้าปัจจุบัน ป้าย' },
  { className: 'bg-bg-page', name: 'bg-page', use: 'พื้นหน้า' },
  { className: 'bg-surface-base', name: 'surface-base', use: 'การ์ด' },
  { className: 'bg-status-error', name: 'status-error', use: 'ข้อผิดพลาด' },
  { className: 'bg-status-closed', name: 'status-closed', use: 'สถานะที่จบแล้ว' },
];

const SCHEDULE_SAMPLES = [
  { to: '/design/tasks', label: 'ตารางงาน' },
  { to: '/design/tasks?state=quiet', label: 'ตารางงาน วันนี้ไม่มีงาน' },
  { to: '/design/tasks?month=2027-03', label: 'ตารางงาน เดือนที่ไม่มีรายการ' },
  { to: '/design/tasks?state=cut', label: 'ตารางงาน งานเกิน 500 งาน' },
  { to: '/design/tasks?state=loading', label: 'ตารางงาน กำลังโหลด' },
  { to: '/design/tasks?state=error', label: 'ตารางงาน โหลดไม่สำเร็จ' },
  { to: '/design/tasks/1', label: 'หน้าของงาน ผู้สร้างเปิดดู' },
  { to: '/design/tasks/2', label: 'หน้าของงาน บุคลากรอื่นเปิดดู' },
  { to: '/design/tasks/1?as=manager', label: 'หน้าของงาน ผู้ดูแลตารางงานเปิดดู' },
  { to: '/design/tasks/2?as=admin', label: 'หน้าของงาน admin เปิดดู' },
  { to: '/design/tasks/3', label: 'หน้าของงาน งานร่าง' },
  { to: '/design/tasks/5', label: 'หน้าของงาน งานยกเลิก' },
  { to: '/design/tasks/10', label: 'หน้าของงาน งานร่างของคนอื่น' },
  { to: '/design/tasks/1?files=all', label: 'ไฟล์แนบ ทุกสถานะ' },
  { to: '/design/tasks/1?files=down', label: 'ไฟล์แนบ ติดต่อ Google Drive ไม่ได้' },
  { to: '/design/tasks/1?files=removed', label: 'ไฟล์ที่เอาออก กู้คืนได้' },
  { to: '/design/tasks/1?files=full', label: 'ไฟล์ที่เอาออก งานมีครบ 10 ไฟล์' },
  { to: '/design/tasks/1?files=gone', label: 'ไฟล์ที่เอาออก ถูกลบถาวรแล้ว' },
  { to: '/design/tasks/1?files=unreachable', label: 'ไฟล์ที่เอาออก ติดต่อ Google Drive ไม่ได้' },
  { to: '/design/tasks/1?files=android', label: 'ไฟล์แนบ ในแอป LINE บน Android' },
  { to: '/design/tasks/1?files=iphone', label: 'ไฟล์แนบ ในแอป LINE บน iPhone' },
  { to: '/design/tasks/1?files=broken', label: 'ไฟล์แนบ ในแอป LINE ที่เปิดเบราว์เซอร์ไม่ได้' },
  { to: '/design/new-task', label: 'ฟอร์มเพิ่มงาน' },
  { to: '/design/tasks/4/edit', label: 'ฟอร์มแก้ไขงาน' },
  { to: '/design/new-task?copy=4', label: 'ฟอร์มจากการทำสำเนา' },
];

export function OverviewPage() {
  return (
    <>
      <PageHeader title="แบบหน้าตา" lead="หน้าตัวอย่างสำหรับอนุมัติ ข้อมูลทุกอย่างเป็นข้อมูลสมมติ" />
      <div className="space-y-6">
        <SampleLinks title="ตารางงานและไฟล์แนบ" samples={SCHEDULE_SAMPLES} />
        <SampleLinks title="หน้าอื่น" samples={SAMPLES} />
        <Card>
          <CardHeader>
            <CardTitle>สี</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {COLOURS.map(({ className, name, use }) => (
                <li key={name} className="flex items-center gap-3 lg:block">
                  <span
                    aria-hidden="true"
                    className={`block h-14 w-20 shrink-0 rounded-14 border border-border-input lg:w-full ${className}`}
                  />
                  <span className="min-w-0 wrap-anywhere lg:mt-2 lg:block">
                    <span className="block font-medium">{name}</span>
                    <span className="block text-14 text-text-secondary">{use}</span>
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>ตัวอักษร</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="font-heading text-page-title text-brand-dark">ชื่อหน้า Mitr 26</p>
            <p className="font-heading text-card-title text-brand-dark">ชื่อการ์ด Mitr 20</p>
            <p className="font-heading text-row-title text-brand-dark">ชื่อรายการ Mitr 17</p>
            <p>ข้อความ Anuphan 16 อ่านสบายบนมือถือ รองรับสระและวรรณยุกต์ซ้อน เช่น ที่ปรึกษา น้ำดื่ม</p>
            <p className="text-14 text-text-secondary">
              ข้อความประกอบ Anuphan 14 วันที่ 28 ธันวาคม 2569
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>ปุ่ม ป้าย และข้อความแจ้ง</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex flex-wrap gap-3">
              <Button>บันทึกบุคลากร</Button>
              <Button variant="outline">ล้างตัวกรอง</Button>
              <Button variant="ghost">ยกเลิกการเพิ่ม</Button>
              <Button variant="destructive">ถอนการผูก LINE</Button>
              <Button disabled>กำลังบันทึก…</Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge>ปฏิบัติงานอยู่</Badge>
              <Badge variant="attention">รออนุมัติ</Badge>
              <Badge variant="closed">ไม่ปฏิบัติงาน</Badge>
              <Badge variant="error">ถูกปฏิเสธ</Badge>
            </div>
            <div>
              <Notice tone="success" title="บันทึกกลุ่มงานแล้ว" />
              <Notice tone="attention" title="เหลือ admin คนเดียว">
                ให้สิทธิ์ admin กับบุคลากรอีกคน เพื่อให้มีคนดูแลระบบแทนกันได้
              </Notice>
              <Notice tone="error" title="ยังบันทึกบุคลากรไม่ได้">
                รหัส EX002 มีบุคลากรคนอื่นใช้อยู่แล้ว ใส่รหัสอื่นแล้วบันทึกอีกครั้ง
              </Notice>
            </div>
          </CardContent>
        </Card>
      </div>
    </>
  );
}

function SampleLinks({
  title,
  samples,
}: {
  title: string;
  samples: { to: string; label: string }[];
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-x-8 sm:grid-cols-2">
          {samples.map(({ to, label }) => (
            <li key={to}>
              <Link
                to={to}
                className="inline-flex min-h-11 items-center gap-2 font-semibold text-brand-dark underline decoration-brand-dark/30 decoration-2 underline-offset-6 hover:decoration-brand-dark"
              >
                {label}
                <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
              </Link>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
