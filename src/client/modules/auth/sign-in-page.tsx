import type { StaffOption } from '@shared/schemas/staff';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useRef, useState } from 'react';
import { FormField } from '@/components/form-field';
import { Notice } from '@/components/notice';
import { SignInFrame } from '@/components/sign-in-frame';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { ApiError, failureAdvice } from '@/lib/api';
import { ROLE_LABELS } from '../staff';
import { localStaffQueryOptions, useLocalSignIn } from './queries';
import { wasSignedIn } from './session-memory';

export function SignInPage() {
  const [hasEnded] = useState(wasSignedIn);

  return (
    <SignInFrame>
      {hasEnded && (
        <Notice tone="error" title="การเข้าใช้ครั้งก่อนสิ้นสุดแล้ว">
          ระบบจำการเข้าใช้ไว้ 7 วัน เข้าใช้อีกครั้งเพื่อทำงานต่อ
        </Notice>
      )}
      <p className="text-pretty">ส่วนนี้สำหรับบุคลากรของหน่วยงาน</p>
      {import.meta.env.DEV ? (
        <LocalSignIn />
      ) : (
        <p className="mt-4 text-15 text-pretty text-text-secondary">
          การเข้าใช้ด้วย LINE ยังไม่เปิด เมื่อเปิดแล้ว ปุ่มเข้าใช้จะอยู่ตรงนี้
        </p>
      )}
    </SignInFrame>
  );
}

/**
 * Signs a developer in without LINE. A deployed build leaves it out, and the API refuses it
 * everywhere but on a developer's machine.
 */
function LocalSignIn() {
  const people = useQuery(localStaffQueryOptions);

  if (people.data) {
    return people.data.length > 0 ? (
      <LocalSignInForm people={people.data} />
    ) : (
      <p className="mt-4">
        ยังไม่มีบุคลากรสมมติในเครื่องนี้ รัน <code>pnpm db:seed:local</code> แล้วโหลดหน้านี้อีกครั้ง
      </p>
    );
  }
  if (people.isError) {
    return (
      <div className="mt-4">
        <Notice tone="error" title="โหลดรายชื่อบุคลากรสมมติไม่สำเร็จ">
          {failureAdvice(people.error)}
        </Notice>
        <Button
          variant="outline"
          className="w-full"
          onClick={(event) => {
            // What loads next replaces this button, so focus moves to the page before it goes.
            event.currentTarget.closest('main')?.focus({ preventScroll: true });
            void people.refetch();
          }}
        >
          <RefreshCw aria-hidden="true" />
          โหลดรายชื่ออีกครั้ง
        </Button>
      </div>
    );
  }
  return (
    <p role="status" className="mt-4 text-text-secondary">
      กำลังโหลดรายชื่อบุคลากรสมมติ…
    </p>
  );
}

function LocalSignInForm({ people }: { people: StaffOption[] }) {
  const signIn = useLocalSignIn();
  const [staffId, setStaffId] = useState(people[0]?.id ?? 0);
  const choice = useRef<HTMLSelectElement>(null);
  const hasLeft = signIn.error instanceof ApiError && signIn.error.code === 'STAFF_NOT_FOUND';

  return (
    <form
      className="mt-4"
      onSubmit={(event) => {
        event.preventDefault();
        signIn.mutate(staffId, { onError: () => choice.current?.focus() });
      }}
    >
      {signIn.isError && (
        <Notice tone="error" title="ยังเข้าใช้ไม่ได้">
          {hasLeft ? 'แก้ช่องที่มีข้อความสีแดง แล้วเข้าใช้อีกครั้ง' : failureAdvice(signIn.error)}
        </Notice>
      )}
      <FormField
        label="บุคลากรสมมติ"
        hint="มีเฉพาะในเครื่องนักพัฒนา"
        error={hasLeft ? 'บุคลากรคนนี้ไม่ปฏิบัติงานแล้ว เลือกคนอื่น' : undefined}
      >
        {(control) => (
          <NativeSelect
            {...control}
            ref={choice}
            value={staffId}
            onChange={(event) => setStaffId(Number(event.target.value))}
          >
            {people.map(({ id, name, roles }) => (
              <option key={id} value={id}>
                {name}
                {roles.length > 0 && ` (${roles.map((role) => ROLE_LABELS[role]).join(', ')})`}
              </option>
            ))}
          </NativeSelect>
        )}
      </FormField>
      <Button type="submit" className="mt-6 w-full" disabled={signIn.isPending}>
        {signIn.isPending ? 'กำลังเข้าใช้…' : 'เข้าใช้ระบบ'}
      </Button>
    </form>
  );
}
