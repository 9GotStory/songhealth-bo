import type { LineSignInResponse } from '@shared/schemas/auth';
import { useEffect, useRef, useState } from 'react';
import { Notice } from '@/components/notice';
import { Button } from '@/components/ui/button';
import { ApiError, failureAdvice } from '@/lib/api';
import { focusOnMount } from '@/lib/focus';
import {
  hasReturnedFromLine,
  isInLineApp,
  LineCancelledError,
  LineUnavailableError,
} from '@/lib/line';
import { useLineSignIn } from './queries';
import { SessionEndedNotice } from './session-ended-notice';
import { hasSignedOut } from './session-memory';

const isRefusedWith = (error: unknown, code: string) =>
  error instanceof ApiError && error.code === code;

/** Signs in by itself in the LINE app and on the way back from LINE, and with the button elsewhere. */
export function LineSignIn() {
  const signIn = useLineSignIn();
  const [startsByItself] = useState(
    () => hasReturnedFromLine() || (isInLineApp() && !hasSignedOut()),
  );
  const hasStarted = useRef(false);

  useEffect(() => {
    if (startsByItself && !hasStarted.current) {
      hasStarted.current = true;
      signIn.mutate({ renew: false });
    }
  }, [startsByItself, signIn]);

  return (
    <>
      {signIn.isIdle && !startsByItself && <SessionEndedNotice />}
      {signIn.isError && <FailureNotice error={signIn.error} />}
      {signIn.data && signIn.data.outcome !== 'signed-in' && (
        <AccountNotice outcome={signIn.data.outcome} />
      )}
      <p className="text-pretty">ส่วนนี้สำหรับบุคลากรของหน่วยงาน เข้าใช้ด้วยบัญชี LINE ของตัวเอง</p>
      <Button
        className="mt-6 w-full"
        disabled={signIn.isPending}
        onClick={() => signIn.mutate({ renew: isRefusedWith(signIn.error, 'LINE_TOKEN_REJECTED') })}
      >
        {signIn.isPending ? 'กำลังเข้าใช้…' : 'เข้าใช้ด้วย LINE'}
      </Button>
      <p className="mt-4 text-15 text-pretty text-text-secondary">
        เข้าใช้ครั้งแรก เตรียมรหัสบุคลากรไว้ขอผูก LINE แล้วรอ admin อนุมัติ
      </p>
    </>
  );
}

function FailureNotice({ error }: { error: Error }) {
  if (error instanceof LineUnavailableError || isRefusedWith(error, 'LINE_UNAVAILABLE')) {
    return (
      <Notice tone="error" title="ติดต่อ LINE ไม่ได้" ref={focusOnMount}>
        สิทธิ์ยังอยู่เหมือนเดิม รอสักครู่แล้วลองอีกครั้ง
      </Notice>
    );
  }
  if (error instanceof LineCancelledError) {
    return (
      <Notice tone="error" title="ยังไม่ได้อนุญาตใน LINE" ref={focusOnMount}>
        กดเข้าใช้ด้วย LINE อีกครั้ง แล้วเลือกอนุญาตในหน้าของ LINE
      </Notice>
    );
  }
  return (
    <Notice tone="error" title="ยังเข้าใช้ไม่ได้" ref={focusOnMount}>
      {failureAdvice(error)}
    </Notice>
  );
}

const ACCOUNT_NOTICES = {
  unbound: {
    tone: 'attention',
    title: 'บัญชี LINE นี้ยังไม่ได้ผูกกับบุคลากร',
    advice: 'ต้องขอผูก LINE ก่อนจึงเข้าใช้ได้ แบบฟอร์มขอผูก LINE กำลังจัดทำ',
  },
  pending: {
    tone: 'attention',
    title: 'คำขอผูก LINE รออนุมัติ',
    advice: 'เมื่อ admin อนุมัติแล้ว กดเข้าใช้อีกครั้งได้เลย',
  },
  rejected: {
    tone: 'error',
    title: 'คำขอผูก LINE ถูกปฏิเสธ',
    advice: 'ถ้าคิดว่าไม่ถูกต้อง ให้แจ้ง admin',
  },
  inactive: {
    tone: 'error',
    title: 'บัญชี LINE นี้เข้าใช้ไม่ได้',
    advice: 'บุคลากรที่ผูกกับบัญชีนี้ไม่ปฏิบัติงานแล้ว ถ้ายังปฏิบัติงานอยู่ ให้แจ้ง admin',
  },
} as const;

/** Why the LINE account opens nothing, and what its owner can do. */
function AccountNotice({
  outcome,
}: {
  outcome: Exclude<LineSignInResponse['outcome'], 'signed-in'>;
}) {
  const { tone, title, advice } = ACCOUNT_NOTICES[outcome];

  return (
    <Notice tone={tone} title={title} ref={focusOnMount}>
      {advice}
    </Notice>
  );
}
