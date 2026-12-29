import { Link } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';

/** Stands in for a page that this person has no Role Grant for. The title says whom the page is for. */
export function RoleOnlyPage({ title }: { title: string }) {
  return (
    <>
      <PageHeader title={title} lead="ถ้าต้องใช้หน้านี้ แจ้ง admin เพื่อขอสิทธิ์" />
      <Button asChild>
        <Link to="/">กลับหน้าแรก</Link>
      </Button>
    </>
  );
}
