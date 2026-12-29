import { useState } from 'react';
import { Notice } from '@/components/notice';
import { Button } from '@/components/ui/button';
import { focusOnMount } from '@/lib/focus';

interface StaleTaskNoticeProps {
  /** What to do about it, and what loading costs. */
  children: string;
  onReload: () => Promise<void>;
}

/** Someone else changed the Task after this person opened it, so nothing was saved. */
export function StaleTaskNotice({ children, onReload }: StaleTaskNoticeProps) {
  const [isLoading, setIsLoading] = useState(false);

  return (
    <Notice tone="error" title="มีคนแก้งานนี้ไปก่อนแล้ว" ref={focusOnMount}>
      <span className="block">{children}</span>
      <Button
        type="button"
        variant="outline"
        className="mt-3"
        disabled={isLoading}
        onClick={() => {
          setIsLoading(true);
          void onReload().finally(() => setIsLoading(false));
        }}
      >
        {isLoading ? 'กำลังโหลด…' : 'โหลดข้อมูลล่าสุด'}
      </Button>
    </Notice>
  );
}
