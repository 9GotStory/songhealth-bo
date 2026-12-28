import { useState } from 'react';
import { Notice } from '@/components/notice';
import { wasSignedIn } from './session-memory';

/** Says why someone who was signed in must sign in again. Nothing for anyone else. */
export function SessionEndedNotice() {
  const [hasEnded] = useState(wasSignedIn);

  return (
    hasEnded && (
      <Notice tone="error" title="การเข้าใช้ครั้งก่อนสิ้นสุดแล้ว">
        ระบบจำการเข้าใช้ไว้ 7 วัน เข้าใช้อีกครั้งเพื่อทำงานต่อ
      </Notice>
    )
  );
}
