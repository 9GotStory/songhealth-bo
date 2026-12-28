import { PageHeader } from '@/components/page-header';
import { EmptyState } from '@/components/states';

/** Holds a menu item's place until the ticket that builds its page. */
export function UnbuiltPage({ title }: { title: string }) {
  return (
    <>
      <PageHeader title={title} />
      <EmptyState title="หน้านี้ยังไม่เปิดใช้">หน้านี้กำลังจัดทำ ระหว่างนี้ใช้หน้าอื่นในเมนูได้ตามปกติ</EmptyState>
    </>
  );
}
