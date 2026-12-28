import { Fact, FactList } from '@/components/fact-list';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export function ProfilePage() {
  return (
    <>
      <PageHeader title="ข้อมูลของฉัน" lead="ถ้าข้อมูลไม่ถูกต้อง แจ้ง admin ให้แก้ไข" />
      <Card>
        <CardHeader>
          <CardTitle>ข้อมูลบุคลากร</CardTitle>
        </CardHeader>
        <CardContent>
          <FactList>
            <Fact term="ชื่อ">นางสาวสมมติ ตั้งใจงาน</Fact>
            <Fact term="รหัสบุคลากร">EX002</Fact>
            <Fact term="กลุ่มงาน">กลุ่มงานส่งเสริมสุขภาพ</Fact>
            <Fact term="ตำแหน่งจริง">นักวิชาการสาธารณสุขชำนาญการ</Fact>
            <Fact term="ตำแหน่งที่ได้รับมอบหมาย">หัวหน้ากลุ่มงานส่งเสริมสุขภาพ</Fact>
            <Fact term="ประเภทบุคลากร">ข้าราชการ</Fact>
            <Fact term="วันเกิด">14 กุมภาพันธ์ 2533</Fact>
            <Fact term="สิทธิ์เสริม">
              <span className="flex flex-wrap gap-2">
                <Badge>admin</Badge>
                <Badge>ผู้ดูแลตารางงาน</Badge>
              </span>
            </Fact>
          </FactList>
        </CardContent>
      </Card>
    </>
  );
}
