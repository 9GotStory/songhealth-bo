import type { Category, StaffListEntry } from '@shared/schemas/staff';
import { useQuery } from '@tanstack/react-query';
import { Plus, Search } from 'lucide-react';
import { useRef } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { ChoiceChips } from '@/components/choice-chips';
import { Notice } from '@/components/notice';
import { PageHeader } from '@/components/page-header';
import { RowLink } from '@/components/row-link';
import { EmptyState, ListSkeleton, LoadError } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { failureAdvice } from '@/lib/api';
import { focusInPlace } from '@/lib/focus';
import { categoriesQueryOptions, staffListQueryOptions } from './queries';
import { STATUS_LABELS } from './staff-status';
import { useJustSaved } from './use-just-saved';

const STATUS_CHOICES = [
  { value: 'active', label: STATUS_LABELS.active },
  { value: 'inactive', label: STATUS_LABELS.inactive },
  { value: 'all', label: 'ทั้งหมด' },
] as const;

/** Stands in the address for people who belong to none. */
const NO_DEPARTMENT = 'none';

type StatusChoice = (typeof STATUS_CHOICES)[number]['value'];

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
  const searchRef = useRef<HTMLInputElement>(null);
  const { search: filters } = useLocation();
  const [params, setParams] = useSearchParams();
  const search = params.get('q') ?? '';
  const department = params.get('department') ?? '';
  const status: StatusChoice =
    STATUS_CHOICES.find(({ value }) => value === params.get('status'))?.value ?? 'active';

  // Every filter lives in the address, and one that is back at its usual value leaves it.
  const filter = (name: string, value: string, usual = '') =>
    setParams(
      (current) => {
        if (value === usual) {
          current.delete(name);
        } else {
          current.set(name, value);
        }
        return current;
      },
      { replace: true },
    );

  const words = search.trim().toLowerCase();
  const found = staff.filter(
    (person) =>
      (status === 'all' || person.status === status) &&
      (department === '' || String(person.departmentId ?? NO_DEPARTMENT) === department) &&
      (person.name.toLowerCase().includes(words) || person.code.toLowerCase().includes(words)),
  );

  return (
    <>
      <div className="mb-4 space-y-3">
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-brand-dark"
            />
            <Input
              ref={searchRef}
              type="search"
              aria-label="ค้นหาบุคลากร"
              placeholder="ชื่อ หรือรหัสบุคลากร"
              autoComplete="off"
              className="pl-11"
              value={search}
              onChange={(event) => filter('q', event.target.value)}
            />
          </div>
          <NativeSelect
            aria-label="กลุ่มงาน"
            value={department}
            onChange={(event) => filter('department', event.target.value)}
          >
            <option value="">ทุกกลุ่มงาน</option>
            {departments.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
            <option value={NO_DEPARTMENT}>ไม่สังกัดกลุ่มงาน</option>
          </NativeSelect>
        </div>
        <ChoiceChips
          label="สถานะ"
          name="status"
          value={status}
          choices={STATUS_CHOICES}
          onChange={(value) => filter('status', value, 'active')}
        />
      </div>
      <p role="status" className="mb-2 text-15 text-text-secondary">
        พบ {found.length} คน
      </p>
      {found.length > 0 ? (
        <Card>
          <ul className="divide-y px-2 py-1 sm:px-3">
            {found.map((person) => (
              <StaffRow key={person.id} person={person} filters={filters} />
            ))}
          </ul>
        </Card>
      ) : (
        <EmptyState
          title="ไม่พบบุคลากรที่ตรงกับตัวกรอง"
          action={
            <Button
              variant="outline"
              onClick={() => {
                setParams({}, { replace: true });
                searchRef.current?.focus();
              }}
            >
              ล้างตัวกรอง
            </Button>
          }
        >
          ลองพิมพ์ชื่อให้สั้นลง หรือเลือกกลุ่มงานและสถานะอื่น
        </EmptyState>
      )}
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
      {/* Only the exception carries a badge: nearly everyone in the list is active. */}
      {person.status === 'inactive' && (
        <Badge variant="closed" className="mt-1">
          {STATUS_LABELS.inactive}
        </Badge>
      )}
    </RowLink>
  );
}
