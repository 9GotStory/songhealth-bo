import { STAFF_CODE_MAX_LENGTH } from '@shared/schemas/staff';
import { useRef, useState, type FormEvent } from 'react';
import { ConfirmStep } from '@/components/confirm-step';
import { FormField } from '@/components/form-field';
import { Notice } from '@/components/notice';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiError, failureAdvice, hasErrorCode } from '@/lib/api';
import { focusOnMount } from '@/lib/focus';
import {
  describeAnswer,
  STATUS_BY_REFUSAL,
  WITHDRAWN,
  type AccountStatus,
  type AccountView,
} from './account-view';
import { useSendBindingRequest, type useWithdrawBindingRequest } from './queries';

interface BindingRequestProps {
  account: AccountView;
  onChange: (status: AccountStatus) => void;
  /** LINE no longer accepts the token, so the person must sign in to LINE again. */
  onExpired: (error: Error) => void;
}

const isExpired = (error: unknown) => hasErrorCode(error, 'LINE_TOKEN_REJECTED');

/** Asks for the Staff Code and sends it as a Binding Request. */
export function BindingRequestForm({ account, onChange, onExpired }: BindingRequestProps) {
  const send = useSendBindingRequest();
  const codeRef = useRef<HTMLInputElement>(null);
  // The same request keeps its ID when it is sent again, so the Worker does not take it for two.
  const [request, setRequest] = useState(() => ({ code: '', id: crypto.randomUUID() }));
  const [isCodeMissing, setIsCodeMissing] = useState(false);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const staffCode = request.code.trim();
    setIsCodeMissing(staffCode === '');
    if (staffCode === '') {
      send.reset();
      codeRef.current?.focus();
      return;
    }
    send.mutate(
      { idToken: account.idToken, staffCode, requestId: request.id },
      {
        onSuccess: (answer) => {
          if (answer.outcome !== 'signed-in') {
            onChange(describeAnswer(answer, staffCode));
          }
        },
        onError: (error) => {
          const status = error instanceof ApiError ? STATUS_BY_REFUSAL[error.code] : undefined;
          if (status) {
            onChange(status);
          } else if (isExpired(error)) {
            onExpired(error);
          }
        },
      },
    );
  };

  return (
    <form noValidate onSubmit={handleSubmit}>
      {(isCodeMissing || send.isError) && (
        <Notice tone="error" title="ยังส่งคำขอไม่ได้" ref={isCodeMissing ? undefined : focusOnMount}>
          {isCodeMissing ? 'แก้ช่องที่มีข้อความสีแดง แล้วส่งคำขออีกครั้ง' : failureAdvice(send.error)}
        </Notice>
      )}
      <FormField
        label="รหัสบุคลากร"
        hint="ถ้าไม่ทราบรหัสของตัวเอง ให้ถาม admin"
        error={isCodeMissing ? 'กรอกรหัสบุคลากร' : undefined}
      >
        {(control) => (
          <Input
            {...control}
            ref={codeRef}
            name="staff-code"
            value={request.code}
            onChange={(event) => setRequest({ code: event.target.value, id: crypto.randomUUID() })}
            required
            maxLength={STAFF_CODE_MAX_LENGTH}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
          />
        )}
      </FormField>
      <Button type="submit" className="mt-6 w-full" disabled={send.isPending}>
        {send.isPending ? 'กำลังส่งคำขอ…' : 'ส่งคำขอผูก LINE'}
      </Button>
    </form>
  );
}

interface WithdrawRequestProps extends BindingRequestProps {
  /** Held by the page, whose sign-in button waits for it. */
  withdraw: ReturnType<typeof useWithdrawBindingRequest>;
}

/** Lets the person take back the request that waits, to send another. */
export function WithdrawRequest({ account, onChange, onExpired, withdraw }: WithdrawRequestProps) {
  return (
    <div className="mt-3 grid">
      {withdraw.isError && (
        <Notice tone="error" title="ยังยกเลิกคำขอไม่ได้" ref={focusOnMount}>
          {failureAdvice(withdraw.error)}
        </Notice>
      )}
      <ConfirmStep
        action="ยกเลิกคำขอ"
        question="ยกเลิกคำขอผูก LINE นี้ แล้วกรอกรหัสบุคลากรเพื่อส่งใหม่"
        cancelLabel="เก็บคำขอไว้"
        pendingLabel="กำลังยกเลิก…"
        isPending={withdraw.isPending}
        disabled={withdraw.isPending}
        onConfirm={() =>
          withdraw.mutate(account.idToken, {
            onSuccess: (answer) => {
              if (answer.outcome !== 'signed-in') {
                onChange(answer.outcome === 'unbound' ? WITHDRAWN : describeAnswer(answer));
              }
            },
            onError: (error) => {
              if (isExpired(error)) {
                onExpired(error);
              }
            },
          })
        }
      />
    </div>
  );
}
