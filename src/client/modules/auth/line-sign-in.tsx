import { Fragment, useEffect, useEffectEvent, useRef, useState } from 'react';
import { Notice } from '@/components/notice';
import { Button } from '@/components/ui/button';
import { failureAdvice, hasErrorCode } from '@/lib/api';
import { focusOnMount } from '@/lib/focus';
import {
  forgetTripToLine,
  hasLeftForLine,
  hasReturnedFromLine,
  isInLineApp,
  LineCancelledError,
  LineReturnError,
  LineUnavailableError,
} from '@/lib/line';
import { cn } from '@/lib/utils';
import { BindingRequestForm, WithdrawRequest } from './binding-request';
import { describeAnswer, type AccountStatus, type AccountView } from './account-view';
import { useLineSignIn, useWithdrawBindingRequest } from './queries';
import { SessionEndedNotice } from './session-ended-notice';
import { hasSignedOut } from './session-memory';

/** Signs in by itself in the LINE app and on the way back from LINE, and with the button elsewhere. */
export function LineSignIn() {
  const signIn = useLineSignIn();
  const withdraw = useWithdrawBindingRequest();
  const [startsByItself] = useState(
    () => hasReturnedFromLine() || (isInLineApp() && !hasSignedOut()),
  );
  const hasStarted = useRef(false);
  /** Set once LINE has said whose account it is and the Worker gave it no session. */
  const [account, setAccount] = useState<(AccountView & { key: string }) | null>(null);
  /** What went wrong other than in signing in: a trip to LINE without an answer, or an expired token. */
  const [otherError, setOtherError] = useState<Error | null>(() =>
    !startsByItself && hasLeftForLine() ? new LineReturnError() : null,
  );
  const error = signIn.error ?? otherError;

  // A new key each time, so that what follows an answer starts afresh and takes the focus.
  const show = (known: AccountView) => setAccount({ ...known, key: crypto.randomUUID() });

  const enter = (renew: boolean) => {
    setAccount(null);
    setOtherError(null);
    withdraw.reset();
    signIn.mutate(
      { renew },
      {
        onSuccess: ({ idToken, answer }) => {
          if (answer.outcome !== 'signed-in') {
            show({ idToken, ...describeAnswer(answer) });
          }
        },
      },
    );
  };
  const enterByItself = useEffectEvent(() => enter(false));

  useEffect(() => {
    if (startsByItself && !hasStarted.current) {
      hasStarted.current = true;
      enterByItself();
    }
  }, [startsByItself]);

  // Whatever the trip to LINE brought, the next page that opens has nothing to say about it.
  useEffect(() => {
    forgetTripToLine();
  }, []);

  const requestProps = account && {
    account,
    onChange: (status: AccountStatus) => show({ idToken: account.idToken, ...status }),
    onExpired: (error: Error) => {
      setAccount(null);
      setOtherError(error);
    },
  };

  return (
    <Fragment key={account?.key}>
      {signIn.isIdle && !startsByItself && !error && <SessionEndedNotice />}
      {error && <FailureNotice error={error} />}
      {account && (
        <Notice tone={account.notice.tone} title={account.notice.title} ref={focusOnMount}>
          {account.notice.advice}
        </Notice>
      )}
      {requestProps && account?.next === 'ask' ? (
        <BindingRequestForm {...requestProps} />
      ) : (
        <>
          {!account && (
            <p className="text-pretty">ส่วนนี้สำหรับบุคลากรของหน่วยงาน เข้าใช้ด้วยบัญชี LINE ของตัวเอง</p>
          )}
          <Button
            className={cn('w-full', !account && 'mt-6')}
            // Signing in during a withdrawal would show the request as it was before.
            disabled={signIn.isPending || withdraw.isPending}
            onClick={() => enter(hasErrorCode(error, 'LINE_TOKEN_REJECTED'))}
          >
            {signIn.isPending ? 'กำลังเข้าใช้…' : 'เข้าใช้ด้วย LINE'}
          </Button>
          {requestProps && account?.next === 'withdraw' && (
            <WithdrawRequest {...requestProps} withdraw={withdraw} />
          )}
          {!account && (
            <p className="mt-4 text-15 text-pretty text-text-secondary">
              เข้าใช้ครั้งแรก เตรียมรหัสบุคลากรไว้ขอผูก LINE แล้วรอ admin อนุมัติ
            </p>
          )}
        </>
      )}
    </Fragment>
  );
}

function FailureNotice({ error }: { error: Error }) {
  if (error instanceof LineUnavailableError || hasErrorCode(error, 'LINE_UNAVAILABLE')) {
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
  if (error instanceof LineReturnError) {
    return (
      <Notice tone="error" title="กลับจาก LINE แล้วยังเข้าใช้ไม่ได้" ref={focusOnMount}>
        กดเข้าใช้ด้วย LINE อีกครั้ง ถ้ายังกลับมาหน้านี้ ให้เปิดระบบจากแอป LINE หรือใช้เบราว์เซอร์อื่น
      </Notice>
    );
  }
  return (
    <Notice tone="error" title="ยังเข้าใช้ไม่ได้" ref={focusOnMount}>
      {failureAdvice(error)}
    </Notice>
  );
}
