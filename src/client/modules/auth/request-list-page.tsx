import type { LineBindingRecord } from '@shared/schemas/auth';
import type { StaffListEntry } from '@shared/schemas/staff';
import { useQuery } from '@tanstack/react-query';
import { ClipboardDrawing } from '@/components/illustrations';
import { Notice } from '@/components/notice';
import { PageHeader } from '@/components/page-header';
import { RowLink } from '@/components/row-link';
import { EmptyState, ListSkeleton, LoadError } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { failureAdvice } from '@/lib/api';
import { focusInPlace } from '@/lib/focus';
import { NAMELESS_ACCOUNT } from '@/lib/line-account';
import { formatThaiMoment } from '@/lib/thai-date';
import { useJustSaved } from '@/lib/use-just-saved';
import { STATUS_LABELS, staffListQueryOptions } from '../staff';
import { pendingRequestsQueryOptions } from './review-queries';

export function RequestListPage() {
  const saved = useJustSaved();
  const requests = useQuery(pendingRequestsQueryOptions);
  const staff = useQuery(staffListQueryOptions);
  const failed = [requests, staff].filter((query) => query.isError);

  return (
    <>
      <PageHeader title="คำขอผูก LINE" lead="ตรวจว่าเป็นเจ้าตัวก่อนอนุมัติ อนุมัติแล้วผู้ขอเข้าใช้ได้ทันที" />
      {saved && <Notice tone="success" title={saved} ref={focusInPlace} />}
      {requests.data && staff.data ? (
        <RequestList requests={requests.data} staff={staff.data} />
      ) : failed.length > 0 ? (
        <LoadError
          title="โหลดคำขอผูก LINE ไม่สำเร็จ"
          retryLabel="โหลดคำขออีกครั้ง"
          onRetry={() => failed.forEach((query) => void query.refetch())}
        >
          {failureAdvice(failed[0]?.error)}
        </LoadError>
      ) : (
        <ListSkeleton label="กำลังโหลดคำขอผูก LINE" />
      )}
    </>
  );
}

interface RequestListProps {
  requests: LineBindingRecord[];
  staff: StaffListEntry[];
}

function RequestList({ requests, staff }: RequestListProps) {
  if (requests.length === 0) {
    return (
      <EmptyState title="ไม่มีคำขอที่รอตรวจ" drawing={<ClipboardDrawing />}>
        เมื่อมีคนขอผูก LINE คำขอจะแสดงที่นี่
      </EmptyState>
    );
  }
  return (
    <>
      <p role="status" className="mb-2 text-15 text-text-secondary">
        รอตรวจ {requests.length} คำขอ
      </p>
      <Card>
        <ul className="divide-y px-2 py-1 sm:px-3">
          {requests.map((request) => (
            <RequestRow
              key={request.id}
              request={request}
              person={staff.find(({ id }) => id === request.staffId)}
              accounts={
                request.staffId === null
                  ? 1
                  : requests.filter(({ staffId }) => staffId === request.staffId).length
              }
            />
          ))}
        </ul>
      </Card>
    </>
  );
}

interface RequestRowProps {
  request: LineBindingRecord;
  person: StaffListEntry | undefined;
  /** How many LINE accounts ask for the same Staff. */
  accounts: number;
}

function RequestRow({ request, person, accounts }: RequestRowProps) {
  return (
    <RowLink
      to={`/binding-requests/${request.id}`}
      title={request.displayName || NAMELESS_ACCOUNT}
      details={
        <>
          {request.staffId === null ? (
            <Badge variant="attention">รหัสไม่ตรงกับบุคลากรคนใด</Badge>
          ) : (
            <p>{person?.name ?? 'ไม่พบชื่อบุคลากร'}</p>
          )}
          {(accounts > 1 || person?.status === 'inactive') && (
            <p className="mt-1 flex flex-wrap gap-2">
              {accounts > 1 && <Badge variant="attention">{accounts} บัญชีขอผูกกับคนนี้</Badge>}
              {person?.status === 'inactive' && (
                <Badge variant="closed">{STATUS_LABELS.inactive}</Badge>
              )}
            </p>
          )}
        </>
      }
    >
      <p className="text-15">รหัสที่ผู้ขอพิมพ์ {request.enteredCode}</p>
      <p className="text-14 text-text-secondary-on-soft">
        ส่งเมื่อ <time dateTime={request.requestedAt}>{formatThaiMoment(request.requestedAt)}</time>
      </p>
    </RowLink>
  );
}
