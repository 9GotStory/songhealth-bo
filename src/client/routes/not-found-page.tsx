import { Link } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';

export function NotFoundPage() {
  return (
    <>
      <PageHeader title="ไม่พบหน้านี้" lead="ที่อยู่ของหน้าอาจผิด หรือหน้านี้ไม่มีแล้ว" />
      <Button asChild>
        <Link to="/">กลับหน้าแรก</Link>
      </Button>
    </>
  );
}
