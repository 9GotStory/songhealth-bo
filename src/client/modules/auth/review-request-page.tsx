import type { LineBindingRecord } from '@shared/schemas/auth';
import type { StaffListEntry } from '@shared/schemas/staff';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ConfirmStep } from '@/components/confirm-step';
import { Fact, FactList } from '@/components/fact-list';
import { FormField } from '@/components/form-field';
import { Notice } from '@/components/notice';
import { PageHeader } from '@/components/page-header';
import { ListSkeleton, LoadError } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { NativeSelect } from '@/components/ui/native-select';
import { failureAdvice } from '@/lib/api';
import { focusOnMount } from '@/lib/focus';
import { NAMELESS_ACCOUNT } from '@/lib/line-account';
import { formatThaiMoment } from '@/lib/thai-date';
import { staffListQueryOptions } from '../staff';
import { NoteField } from './note-field';
import {
  approvedOf,
  pendingRequestsQueryOptions,
  staffBindingsQueryOptions,
  useReviewBinding,
} from './review-queries';

export function ReviewRequestPage({ id }: { id: number }) {
  const requests = useQuery(pendingRequestsQueryOptions);
  const staff = useQuery(staffListQueryOptions);
  const review = useReviewBinding();
  const failed = [requests, staff].filter((query) => query.isError && !query.data);

  // Once decided it leaves the list, a moment before this page does.
  const decided = review.isPending || review.isSuccess ? review.variables.binding : undefined;
  const request = requests.data?.find((entry) => entry.id === id) ?? decided;

  return (
    <>
      <PageHeader
        title="ตรวจคำขอผูก LINE"
        back={{ to: '/binding-requests', label: 'คำขอผูก LINE' }}
      />
      {failed.length > 0 ? (
        <LoadError
          title="โหลดคำขอผูก LINE ไม่สำเร็จ"
          retryLabel="โหลดคำขออีกครั้ง"
          onRetry={() => failed.forEach((query) => void query.refetch())}
        >
          {failureAdvice(failed[0]?.error)}
        </LoadError>
      ) : !requests.data || !staff.data ? (
        <ListSkeleton label="กำลังโหลดคำขอผูก LINE" />
      ) : request ? (
        <Request
          request={request}
          others={requests.data.filter(
            (other) =>
              other.id !== id && other.staffId !== null && other.staffId === request.staffId,
          )}
          staff={staff.data}
          review={review}
        />
      ) : (
        <>
          <Notice
            tone="attention"
            title="คำขอนี้ไม่รอตรวจแล้ว"
            ref={review.isError ? focusOnMount : undefined}
          >
            ผู้ขอยกเลิกเอง หรือ admin คนอื่นตรวจไปแล้ว ถ้าตรวจแล้ว ดูผลได้ในประวัติการแก้ไข
          </Notice>
          <Button asChild variant="outline">
            <Link to="/binding-requests">กลับไปคำขอผูก LINE</Link>
          </Button>
        </>
      )}
    </>
  );
}

interface RequestProps {
  request: LineBindingRecord;
  /** The other requests that wait for the same Staff. */
  others: LineBindingRecord[];
  staff: StaffListEntry[];
  review: ReturnType<typeof useReviewBinding>;
}

const accountName = ({ displayName }: LineBindingRecord) => displayName || NAMELESS_ACCOUNT;

function Request({ request, others, staff, review }: RequestProps) {
  const navigate = useNavigate();
  const choiceRef = useRef<HTMLSelectElement>(null);
  const [chosenId, setChosenId] = useState<number | null>(null);
  const [isChoiceMissing, setIsChoiceMissing] = useState(false);
  const [note, setNote] = useState('');

  const staffId = request.staffId ?? chosenId;
  const person = staff.find(({ id }) => id === staffId);
  const name = person?.name ?? 'บุคลากรที่ไม่พบชื่อ';
  const bindings = useQuery({
    ...staffBindingsQueryOptions(staffId ?? 0),
    enabled: staffId !== null,
  });
  const approved = bindings.data && approvedOf(bindings.data);
  // Right after the approval it is this very request.
  const current = approved?.id === request.id ? undefined : approved;

  const leave = (saved: string) => navigate('/binding-requests', { state: { saved } });
  const approve = () => {
    setIsChoiceMissing(staffId === null);
    if (staffId === null) {
      choiceRef.current?.focus();
      return;
    }
    review.mutate(
      { action: 'approve', binding: request, json: { staffId, note } },
      { onSuccess: () => leave(`อนุมัติคำขอผูก LINE ของ ${name} แล้ว`) },
    );
  };
  const reject = () =>
    review.mutate(
      { action: 'reject', binding: request, json: { note } },
      { onSuccess: () => leave(`ปฏิเสธคำขอผูก LINE ของบัญชี ${accountName(request)} แล้ว`) },
    );
  const underWay = review.isPending ? review.variables.action : undefined;

  return (
    <div className="max-w-3xl">
      {others.length > 0 && (
        <Notice tone="attention" title={`มีอีก ${others.length} บัญชีที่ขอผูกกับคนนี้`}>
          {others.map(accountName).join(', ')} ตรวจให้แน่ใจว่าบัญชีใดเป็นของเจ้าตัว
        </Notice>
      )}
      <Card className="p-5 sm:p-7">
        <h2 className="mb-4 text-card-title">ข้อมูลคำขอ</h2>
        <FactList>
          <Fact term="ชื่อใน LINE">{accountName(request)}</Fact>
          <Fact term="รหัสที่ผู้ขอพิมพ์">{request.enteredCode}</Fact>
          <Fact term="ส่งเมื่อ">
            <time dateTime={request.requestedAt}>{formatThaiMoment(request.requestedAt)}</time>
          </Fact>
          <Fact term="บุคลากรที่รหัสตรง">
            {request.staffId === null
              ? 'ไม่ตรงกับบุคลากรคนใด'
              : [
                  name,
                  // There is room for one position, so the main assigned one stands for the rest.
                  ...(person ? [person.assignedPositions[0] ?? person.position] : []),
                  ...(person ? [person.department ?? 'ไม่สังกัดกลุ่มงาน'] : []),
                ]}
          </Fact>
          <Fact term="บัญชีที่ผูกอยู่เดิม">
            {staffId === null
              ? 'เลือกบุคลากรก่อน'
              : bindings.data
                ? current
                  ? accountName(current)
                  : 'ไม่มี'
                : bindings.isError
                  ? 'ตรวจไม่ได้'
                  : 'กำลังตรวจ…'}
          </Fact>
        </FactList>
      </Card>

      <Card className="mt-6 space-y-6 p-5 sm:p-7">
        <h2 className="text-card-title">ผลการตรวจ</h2>
        {review.isError && (
          <Notice tone="error" title="ยังบันทึกผลการตรวจไม่ได้" ref={focusOnMount}>
            {failureAdvice(review.error)}
          </Notice>
        )}
        {request.staffId === null && (
          <FormField
            label="บุคลากรที่จะผูกกับบัญชีนี้"
            hint="เลือกเมื่อแน่ใจว่าเป็นเจ้าของบัญชี LINE นี้ ถ้าจะปฏิเสธ ไม่ต้องเลือก"
            error={isChoiceMissing ? 'เลือกบุคลากรก่อนอนุมัติ' : undefined}
          >
            {(control) => (
              <NativeSelect
                {...control}
                ref={choiceRef}
                name="staff"
                autoComplete="off"
                value={chosenId ?? ''}
                disabled={review.isPending}
                onChange={(event) => {
                  setChosenId(event.target.value === '' ? null : Number(event.target.value));
                  setIsChoiceMissing(false);
                }}
              >
                <option value="">ยังไม่เลือก</option>
                {staff
                  .filter(({ status }) => status === 'active')
                  .map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name} (รหัส {entry.code})
                    </option>
                  ))}
              </NativeSelect>
            )}
          </FormField>
        )}
        <NoteField
          hint="ถ้าปฏิเสธ ผู้ขอจะเห็นข้อความนี้ ถ้าอนุมัติ เห็นเฉพาะ admin"
          value={note}
          onChange={setNote}
          disabled={review.isPending}
        />
        <div className="space-y-4">
          {person?.status === 'inactive' ? (
            <p className="max-w-[65ch] font-medium">
              คนนี้ไม่ปฏิบัติงาน จึงอนุมัติไม่ได้{' '}
              <Link to={`/staff/${person.id}`} className="underline underline-offset-4">
                เปลี่ยนเป็นปฏิบัติงานอยู่
              </Link>{' '}
              ก่อน หรือปฏิเสธคำขอ
            </p>
          ) : bindings.isError && !bindings.data ? (
            <div>
              <Notice tone="error" title="ตรวจบัญชีเดิมของคนนี้ไม่ได้">
                {failureAdvice(bindings.error)}
              </Notice>
              <Button variant="outline" onClick={() => void bindings.refetch()}>
                ตรวจบัญชีเดิมอีกครั้ง
              </Button>
            </div>
          ) : current ? (
            <ConfirmStep
              // Another choice is another question.
              key={staffId}
              action="อนุมัติและถอนบัญชีเดิม"
              question={`อนุมัติคำขอผูก LINE ของ ${name} แล้วถอนบัญชีเดิม ${accountName(current)} คนนี้จะหลุดจากระบบทันที และเข้าใช้ด้วยบัญชีใหม่เท่านั้น`}
              cancelLabel="ยกเลิกการอนุมัติ"
              pendingLabel="กำลังอนุมัติ…"
              isPending={underWay === 'approve'}
              disabled={review.isPending}
              onConfirm={approve}
            />
          ) : (
            <Button disabled={review.isPending || bindings.isLoading} onClick={approve}>
              {underWay === 'approve'
                ? 'กำลังอนุมัติ…'
                : bindings.isLoading
                  ? 'กำลังตรวจบัญชีเดิม…'
                  : 'อนุมัติคำขอ'}
            </Button>
          )}
          <div>
            <ConfirmStep
              action="ปฏิเสธคำขอ"
              question={`ปฏิเสธคำขอผูก LINE ของบัญชี ${accountName(request)} ${
                note.trim() ? `ผู้ขอจะเห็นหมายเหตุ: ${note.trim()}` : 'ผู้ขอจะไม่ทราบเหตุ เพราะยังไม่มีหมายเหตุ'
              }`}
              cancelLabel="ยกเลิกการปฏิเสธ"
              pendingLabel="กำลังปฏิเสธ…"
              isPending={underWay === 'reject'}
              disabled={review.isPending}
              onConfirm={reject}
            />
          </div>
        </div>
      </Card>
    </div>
  );
}
