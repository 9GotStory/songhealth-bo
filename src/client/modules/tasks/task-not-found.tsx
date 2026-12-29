import { Link } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { scheduleAddress, useOpenedFrom } from './schedule-address';

/** Someone else's draft gets the same page as a Task that does not exist. */
export function TaskNotFound() {
  return (
    <>
      <PageHeader title="ไม่พบงานนี้" lead="งานนี้อาจถูกลบแล้ว หรือที่อยู่ไม่ถูกต้อง ถ้าได้ลิงก์มา ให้ถามคนที่ส่ง" />
      <Button asChild>
        <Link to={scheduleAddress(useOpenedFrom())}>กลับไปตารางงาน</Link>
      </Button>
    </>
  );
}
