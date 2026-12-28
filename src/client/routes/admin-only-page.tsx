import { Link } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';

export function AdminOnlyPage() {
  return (
    <>
      <PageHeader title="หน้านี้สำหรับ admin" lead="ถ้าต้องใช้หน้านี้ แจ้ง admin เพื่อขอสิทธิ์" />
      <Button asChild>
        <Link to="/">กลับหน้าแรก</Link>
      </Button>
    </>
  );
}
