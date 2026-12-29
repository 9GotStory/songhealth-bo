import type { Category, StaffListEntry } from '@shared/schemas/staff';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { Link, useLocation } from 'react-router';
import { Notice } from '@/components/notice';
import { PageHeader } from '@/components/page-header';
import { RowLink } from '@/components/row-link';
import { ListSkeleton, LoadError } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { failureAdvice } from '@/lib/api';
import { focusInPlace } from '@/lib/focus';
import { activeAdmins } from './last-admin';
import { categoriesQueryOptions, staffListQueryOptions } from './queries';
import { ROLE_LABELS } from './role-labels';
import { StaffFinder } from './staff-finder';
import { STATUS_LABELS } from './staff-status';
import { useAddressFilters } from '@/lib/use-address-filters';
import { useJustSaved } from '@/lib/use-just-saved';

const STATUS_CHOICES = [
  { value: 'active', label: STATUS_LABELS.active },
  { value: 'inactive', label: STATUS_LABELS.inactive },
  { value: 'all', label: 'ทุกสถานะ' },
] as const;

type StatusChoice = (typeof STATUS_CHOICES)[number]['value'];

const USUAL_STATUS: StatusChoice = 'active';

export function StaffListPage() {
  const saved = useJustSaved();
  const staff = useQuery(staffListQueryOptions);
  const departments = useQuery(categoriesQueryOptions('departments'));
  const failed = [staff, departments].filter((query) => query.isError);

  return (
    <>
      <PageHeader
        title="บุคลากร"
        lead="เพิ่มและแก้ไขข้อมูลบุคลากรของหน่วยงาน"
        action={
          <Button asChild>
            <Link to="/staff/new">
              <Plus aria-hidden="true" />
              เพิ่มบุคลากร
            </Link>
          </Button>
        }
      />
      {saved && <Notice tone="success" title={`บันทึก ${saved} แล้ว`} ref={focusInPlace} />}
      {staff.data && departments.data ? (
        <StaffList staff={staff.data} departments={departments.data} />
      ) : failed.length > 0 ? (
        <LoadError
          title="โหลดรายชื่อบุคลากรไม่สำเร็จ"
          retryLabel="โหลดรายชื่ออีกครั้ง"
          onRetry={() => failed.forEach((query) => void query.refetch())}
        >
          {failureAdvice(failed[0]?.error)}
        </LoadError>
      ) : (
        <ListSkeleton label="กำลังโหลดรายชื่อบุคลากร" />
      )}
    </>
  );
}

interface StaffListProps {
  staff: StaffListEntry[];
  departments: Category[];
}

function StaffList({ staff, departments }: StaffListProps) {
  const { search: filters } = useLocation();
  const { params, filter } = useAddressFilters();
  const status: StatusChoice =
    STATUS_CHOICES.find(({ value }) => value === params.get('status'))?.value ?? USUAL_STATUS;

  const [onlyAdmin, secondAdmin] = activeAdmins(staff);

  return (
    <>
      {onlyAdmin && !secondAdmin && (
        <Notice tone="attention" title="เหลือ admin คนเดียว">
          ตอนนี้มี {onlyAdmin.name} คนเดียว ให้สิทธิ์ admin กับบุคลากรอีกคน เพื่อให้มีคนดูแลระบบแทนกันได้
        </Notice>
      )}
      <StaffFinder
        staff={staff.filter((person) => status === 'all' || person.status === status)}
        departments={departments}
        searchHint="ชื่อ หรือรหัสบุคลากร"
        searched={({ name, code }) => [name, code]}
        moreFilters={[
          {
            label: 'สถานะ',
            value: status,
            usual: USUAL_STATUS,
            choices: STATUS_CHOICES,
            onChange: (value) => filter('status', value, USUAL_STATUS),
          },
        ]}
        counted={status === 'active' ? 'คนที่ปฏิบัติงานอยู่' : 'คน'}
        advice="ลองพิมพ์ชื่อให้สั้นลง หรือเลือกกลุ่มงานและสถานะอื่น"
        row={(person) => <StaffRow person={person} filters={filters} />}
      />
    </>
  );
}

/** `filters` goes along in the address, so the way back leads to the same list. */
function StaffRow({ person, filters }: { person: StaffListEntry; filters: string }) {
  return (
    <RowLink
      to={`/staff/${person.id}${filters}`}
      title={person.name}
      details={
        <>
          {/* There is room for one position, so the main assigned one stands for the rest. */}
          <p>{person.assignedPositions[0] ?? person.position}</p>
          <p className="text-text-secondary-on-soft">{person.department ?? 'ไม่สังกัดกลุ่มงาน'}</p>
        </>
      }
    >
      <p className="text-14 text-text-secondary-on-soft">รหัส {person.code}</p>
      {/* Only the exception carries a badge: nearly everyone is active and holds no Role Grant. */}
      {(person.status === 'inactive' || person.roles.length > 0) && (
        <p className="mt-1 flex flex-wrap gap-2">
          {person.status === 'inactive' && <Badge variant="closed">{STATUS_LABELS.inactive}</Badge>}
          {person.roles.map((role) => (
            <Badge key={role}>{ROLE_LABELS[role]}</Badge>
          ))}
        </p>
      )}
    </RowLink>
  );
}
