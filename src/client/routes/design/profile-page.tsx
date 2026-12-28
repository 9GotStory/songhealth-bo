import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

const FACTS = [
  { term: 'ชื่อ', value: 'นางสาวสมมติ ตั้งใจงาน' },
  { term: 'รหัสบุคลากร', value: 'EX002' },
  { term: 'กลุ่มงาน', value: 'กลุ่มงานส่งเสริมสุขภาพ' },
  { term: 'ตำแหน่งจริง', value: 'นักวิชาการสาธารณสุขชำนาญการ' },
  { term: 'ตำแหน่งที่ได้รับมอบหมาย', value: 'หัวหน้ากลุ่มงานส่งเสริมสุขภาพ' },
  { term: 'ประเภทบุคลากร', value: 'ข้าราชการ' },
  { term: 'วันเกิด', value: '14 กุมภาพันธ์ 2533' },
];

export function ProfilePage() {
  return (
    <>
      <PageHeader title="ข้อมูลของฉัน" lead="ถ้าข้อมูลไม่ถูกต้อง แจ้ง admin ให้แก้ไข" />
      <Card>
        <CardHeader>
          <CardTitle>ข้อมูลบุคลากร</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="divide-y">
            {FACTS.map(({ term, value }) => (
              <div
                key={term}
                className="py-3 first:pt-0 sm:grid sm:grid-cols-[14rem_minmax(0,1fr)]"
              >
                <dt className="text-15 text-text-secondary">{term}</dt>
                <dd className="font-medium wrap-anywhere">{value}</dd>
              </div>
            ))}
            <div className="py-3 last:pb-0 sm:grid sm:grid-cols-[14rem_minmax(0,1fr)]">
              <dt className="text-15 text-text-secondary">สิทธิ์เสริม</dt>
              <dd className="flex flex-wrap gap-2">
                <Badge>admin</Badge>
                <Badge>ผู้ดูแลตารางงาน</Badge>
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>
    </>
  );
}
