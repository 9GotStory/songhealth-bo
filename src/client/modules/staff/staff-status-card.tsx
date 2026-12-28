import type { StaffStatus } from '@shared/schemas/staff';
import { ConfirmStep } from '@/components/confirm-step';
import { Notice } from '@/components/notice';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { failureAdvice } from '@/lib/api';
import { focusOnMount } from '@/lib/focus';
import { LEAVES_ONE_ADMIN } from './active-admins';
import { STATUS_LABELS } from './staff-status';

interface StaffStatusCardProps {
  name: string;
  status: StaffStatus;
  /** How many others are an admin, for someone who counts as one. Left out while nobody knows. */
  otherAdmins?: number;
  /** Asks for the change. What follows a success is up to the page. */
  onChange: (status: StaffStatus) => void;
  isChanging: boolean;
  /** Why the last change did not happen. */
  error: Error | null;
}

/** Someone who leaves is never deleted: what they did before still shows their name. */
export function StaffStatusCard({
  name,
  status,
  otherAdmins,
  onChange,
  isChanging,
  error,
}: StaffStatusCardProps) {
  const isActive = status === 'active';

  return (
    <Card className="mt-6 max-w-3xl space-y-4 p-5 sm:p-7">
      <h2 className="text-card-title">สถานะการปฏิบัติงาน</h2>
      <Badge variant={isActive ? 'default' : 'closed'}>{STATUS_LABELS[status]}</Badge>
      <p className="max-w-[65ch] text-text-secondary">
        {isActive
          ? 'เมื่อย้ายออก ให้เปลี่ยนเป็นไม่ปฏิบัติงานแทนการลบ รายการเก่าจะยังแสดงชื่อ'
          : 'เมื่อเปลี่ยนกลับ คนที่เคยผูก LINE ไว้เข้าใช้ด้วยบัญชีเดิมได้ทันที'}
      </p>
      {error && (
        <Notice tone="error" title="ยังเปลี่ยนสถานะไม่ได้" ref={focusOnMount}>
          {failureAdvice(error)}
        </Notice>
      )}
      {!isActive ? (
        <Button variant="outline" disabled={isChanging} onClick={() => onChange('active')}>
          {isChanging ? 'กำลังเปลี่ยน…' : 'เปลี่ยนเป็นปฏิบัติงานอยู่'}
        </Button>
      ) : otherAdmins === 0 ? (
        <p className="max-w-[65ch] font-medium">
          คนนี้เป็น admin คนเดียว จึงเปลี่ยนเป็นไม่ปฏิบัติงานไม่ได้ ให้สิทธิ์ admin กับบุคลากรอีกคนก่อน
        </p>
      ) : (
        <ConfirmStep
          action="เปลี่ยนเป็นไม่ปฏิบัติงาน"
          question={[
            `เปลี่ยน ${name} เป็นไม่ปฏิบัติงาน`,
            'คนนี้จะหลุดจากระบบทันที และเข้าใช้ไม่ได้จนกว่าจะเปลี่ยนกลับ',
            ...(otherAdmins === 1 ? [LEAVES_ONE_ADMIN] : []),
          ].join(' ')}
          cancelLabel="ยกเลิกการเปลี่ยน"
          pendingLabel="กำลังเปลี่ยน…"
          isPending={isChanging}
          onConfirm={() => onChange('inactive')}
        />
      )}
    </Card>
  );
}
