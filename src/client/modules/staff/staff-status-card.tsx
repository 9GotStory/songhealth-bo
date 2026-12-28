import type { StaffStatus } from '@shared/schemas/staff';
import { useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Notice } from '@/components/notice';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { failureAdvice } from '@/lib/api';
import { STATUS_LABELS } from './staff-status';

interface StaffStatusCardProps {
  name: string;
  status: StaffStatus;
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
  onChange,
  isChanging,
  error,
}: StaffStatusCardProps) {
  const [isAsking, setIsAsking] = useState(false);
  const questionId = useId();
  const askRef = useRef<HTMLButtonElement>(null);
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
      ) : !isAsking ? (
        <Button ref={askRef} variant="outline" onClick={() => setIsAsking(true)}>
          เปลี่ยนเป็นไม่ปฏิบัติงาน
        </Button>
      ) : (
        <div
          ref={focusOnMount}
          role="group"
          tabIndex={-1}
          aria-labelledby={questionId}
          className="border-t pt-4"
        >
          <p id={questionId} className="max-w-[65ch] font-medium wrap-anywhere">
            เปลี่ยน {name} เป็นไม่ปฏิบัติงาน คนนี้จะหลุดจากระบบทันที และเข้าใช้ไม่ได้จนกว่าจะเปลี่ยนกลับ
          </p>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row">
            <Button
              variant="destructive"
              disabled={isChanging}
              onClick={() => onChange('inactive')}
            >
              {isChanging ? 'กำลังเปลี่ยน…' : 'เปลี่ยนเป็นไม่ปฏิบัติงาน'}
            </Button>
            <Button
              variant="ghost"
              disabled={isChanging}
              onClick={() => {
                // The button that asked must be back before it can take focus.
                flushSync(() => setIsAsking(false));
                askRef.current?.focus();
              }}
            >
              ยกเลิกการเปลี่ยน
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

const focusOnMount = (element: HTMLElement | null) => element?.focus();
