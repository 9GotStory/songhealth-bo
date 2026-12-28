import type { LineBindingRecord, LineBindingStatus } from '@shared/schemas/auth';
import type { StaffListEntry } from '@shared/schemas/staff';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ConfirmStep } from '@/components/confirm-step';
import { Disclosure } from '@/components/disclosure';
import { Notice } from '@/components/notice';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { failureAdvice } from '@/lib/api';
import { focusOnMount } from '@/lib/focus';
import { NAMELESS_ACCOUNT } from '@/lib/line-account';
import { formatThaiMoment } from '@/lib/thai-date';
import { activeAdmins, staffListQueryOptions } from '../staff';
import { NoteField } from './note-field';
import { approvedOf, staffBindingsQueryOptions, useReviewBinding } from './review-queries';

interface LineBindingCardProps {
  staff: { id: number; name: string };
}

/** The LINE account of one Staff, for an admin: which it is, how to revoke it, and every request. */
export function LineBindingCard({ staff }: LineBindingCardProps) {
  const bindings = useQuery(staffBindingsQueryOptions(staff.id));
  // It tells who the last admin is, so nothing can be revoked before it is here.
  const people = useQuery(staffListQueryOptions);
  const revoke = useReviewBinding();
  const failed = [bindings, people].filter((query) => query.isError && !query.data);
  const current = bindings.data && approvedOf(bindings.data);

  return (
    <Card className="mt-6 max-w-3xl space-y-4 p-5 sm:p-7">
      <h2 className="text-card-title">การผูก LINE</h2>
      {revoke.isSuccess && (
        <Notice tone="success" title={`ถอนการผูก LINE ของ ${staff.name} แล้ว`} ref={focusOnMount} />
      )}
      {revoke.isError && (
        <Notice tone="error" title="ยังถอนการผูก LINE ไม่ได้" ref={focusOnMount}>
          {failureAdvice(revoke.error)}
        </Notice>
      )}
      {bindings.data && people.data ? (
        <>
          {current ? (
            <CurrentBinding
              key={current.id}
              binding={current}
              staff={staff}
              isLastAdmin={isLastAdmin(people.data, staff.id)}
              onRevoke={(note) =>
                revoke.mutate({ action: 'revoke', binding: current, json: { note } })
              }
              isRevoking={revoke.isPending}
            />
          ) : (
            <p className="text-text-secondary">ยังไม่ได้ผูกบัญชี LINE</p>
          )}
          {bindings.data.length > 0 && <Requests bindings={bindings.data} people={people.data} />}
        </>
      ) : failed.length > 0 ? (
        <div>
          <Notice tone="error" title="โหลดการผูก LINE ไม่สำเร็จ">
            {failureAdvice(failed[0]?.error)}
          </Notice>
          <Button variant="outline" onClick={() => failed.forEach((query) => void query.refetch())}>
            โหลดการผูก LINE อีกครั้ง
          </Button>
        </div>
      ) : (
        <p role="status" className="text-text-secondary">
          กำลังโหลดการผูก LINE…
        </p>
      )}
    </Card>
  );
}

function isLastAdmin(people: StaffListEntry[], id: number): boolean {
  const [onlyAdmin, secondAdmin] = activeAdmins(people);
  return onlyAdmin?.id === id && !secondAdmin;
}

interface CurrentBindingProps extends LineBindingCardProps {
  isLastAdmin: boolean;
  binding: LineBindingRecord;
  onRevoke: (note: string) => void;
  isRevoking: boolean;
}

function CurrentBinding({
  binding,
  staff,
  isLastAdmin,
  onRevoke,
  isRevoking,
}: CurrentBindingProps) {
  const [note, setNote] = useState('');

  return (
    <>
      <p>
        ผูกกับบัญชี{' '}
        <span className="font-medium wrap-anywhere">{binding.displayName || NAMELESS_ACCOUNT}</span>
      </p>
      <ConfirmStep
        action="ถอนการผูก LINE"
        question={[
          `ถอนการผูก LINE ของ ${staff.name}`,
          'คนนี้จะหลุดจากระบบทันที และต้องขอผูกใหม่จึงจะเข้าใช้ได้',
          ...(isLastAdmin
            ? ['คนนี้เป็น admin คนเดียว หลังถอนจะไม่มี admin เข้าระบบได้ จนกว่าเจ้าของระบบจะกู้สิทธิ์ให้']
            : []),
        ].join(' ')}
        cancelLabel="ยกเลิกการถอน"
        pendingLabel="กำลังถอนการผูก LINE…"
        isPending={isRevoking}
        disabled={isRevoking}
        onConfirm={() => onRevoke(note)}
      >
        <NoteField hint="เห็นเฉพาะ admin" value={note} onChange={setNote} disabled={isRevoking} />
      </ConfirmStep>
    </>
  );
}

/** What the screen calls each status, and what was done to give it. */
const STATUSES: Record<
  LineBindingStatus,
  { label: string; badge: BadgeProps['variant']; verb: string }
> = {
  pending: { label: 'รออนุมัติ', badge: 'attention', verb: '' },
  approved: { label: 'ผูกอยู่', badge: 'default', verb: 'อนุมัติ' },
  rejected: { label: 'ถูกปฏิเสธ', badge: 'error', verb: 'ปฏิเสธ' },
  revoked: { label: 'ถอนแล้ว', badge: 'closed', verb: 'ถอน' },
  withdrawn: { label: 'ผู้ขอยกเลิก', badge: 'closed', verb: 'ยกเลิก' },
};

interface RequestsProps {
  bindings: LineBindingRecord[];
  people: StaffListEntry[];
}

function Requests({ bindings, people }: RequestsProps) {
  return (
    <Disclosure summary={`ประวัติคำขอผูก LINE (${bindings.length} คำขอ)`}>
      <ul className="divide-y border-t">
        {bindings.map((binding) => {
          const { label, badge, verb } = STATUSES[binding.status];
          const reviewer = people.find(({ id }) => id === binding.reviewedBy)?.name;
          return (
            <li key={binding.id} className="space-y-1 py-4 text-15 wrap-anywhere last:pb-0">
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-medium">{binding.displayName || NAMELESS_ACCOUNT}</span>
                <Badge variant={badge}>{label}</Badge>
              </p>
              <p>รหัสที่ผู้ขอพิมพ์ {binding.enteredCode}</p>
              <p className="text-14 text-text-secondary">
                ส่งเมื่อ{' '}
                <time dateTime={binding.requestedAt}>{formatThaiMoment(binding.requestedAt)}</time>
              </p>
              {binding.reviewedAt && (
                <p className="text-14 text-text-secondary">
                  {verb}
                  {reviewer && `โดย ${reviewer}`} เมื่อ{' '}
                  <time dateTime={binding.reviewedAt}>{formatThaiMoment(binding.reviewedAt)}</time>
                </p>
              )}
              {binding.note && <p>หมายเหตุ: {binding.note}</p>}
            </li>
          );
        })}
      </ul>
    </Disclosure>
  );
}
