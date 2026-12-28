import { ChevronRight, Plus, Search } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ChoiceChips } from '@/components/choice-chips';
import { PeopleDrawing } from '@/components/illustrations';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ListSkeleton, LoadError } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { DEPARTMENTS, STAFF, type SampleStaff, type StaffStatus } from './sample-data';

const STATUS_LABELS: Record<StaffStatus, string> = {
  active: 'ปฏิบัติงานอยู่',
  inactive: 'ไม่ปฏิบัติงาน',
};

const STATUS_CHOICES = [
  { value: 'active', label: STATUS_LABELS.active },
  { value: 'inactive', label: STATUS_LABELS.inactive },
  { value: 'all', label: 'ทั้งหมด' },
] as const;

export function StaffListPage() {
  const [params, setParams] = useSearchParams();
  const state = params.get('state');

  return (
    <>
      <PageHeader
        title="บุคลากร"
        lead="เพิ่มและแก้ไขข้อมูลบุคลากรของหน่วยงาน"
        action={state !== 'empty' && <AddStaffLink />}
      />
      {state === 'loading' && <ListSkeleton label="กำลังโหลดรายชื่อบุคลากร" />}
      {state === 'error' && (
        <LoadError
          title="โหลดรายชื่อบุคลากรไม่สำเร็จ"
          retryLabel="โหลดรายชื่ออีกครั้ง"
          onRetry={() => setParams({})}
        >
          เชื่อมต่อระบบไม่ได้ ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง
        </LoadError>
      )}
      {state === 'empty' && (
        <EmptyState title="ยังไม่มีบุคลากรในระบบ" drawing={<PeopleDrawing />} action={<AddStaffLink />}>
          เพิ่มบุคลากรคนแรก แล้วแจ้งรหัสบุคลากรให้คนนั้นใช้ขอผูก LINE
        </EmptyState>
      )}
      {state === null && <StaffList />}
    </>
  );
}

function AddStaffLink() {
  return (
    <Button asChild>
      <Link to="/design/staff/new">
        <Plus aria-hidden="true" />
        เพิ่มบุคลากร
      </Link>
    </Button>
  );
}

function StaffList() {
  const searchRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('');
  const [status, setStatus] = useState<StaffStatus | 'all'>('active');

  const words = search.trim().toLowerCase();
  const found = STAFF.filter(
    (person) =>
      (status === 'all' || person.status === status) &&
      (department === '' || person.department === department) &&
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
              className="pl-11"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <NativeSelect
            aria-label="กลุ่มงาน"
            value={department}
            onChange={(event) => setDepartment(event.target.value)}
          >
            <option value="">ทุกกลุ่มงาน</option>
            {DEPARTMENTS.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </NativeSelect>
        </div>
        <ChoiceChips
          label="สถานะ"
          name="status"
          value={status}
          choices={STATUS_CHOICES}
          onChange={setStatus}
        />
      </div>
      <p role="status" className="mb-2 text-15 text-text-secondary">
        พบ {found.length} คน
      </p>
      {found.length > 0 ? (
        <Card>
          <ul className="divide-y px-2 py-1 sm:px-3">
            {found.map((person) => (
              <StaffRow key={person.code} person={person} />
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
                setSearch('');
                setDepartment('');
                setStatus('active');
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

function StaffRow({ person }: { person: SampleStaff }) {
  const nameId = `staff-${person.code}`;

  return (
    <li className="py-1">
      <div className="relative flex items-center gap-4 rounded-18 px-3 py-3.5 hover:bg-surface-soft motion-safe:transition-colors">
        <div className="grid min-w-0 flex-1 gap-x-6 gap-y-1 md:grid-cols-2 md:items-center">
          <div className="min-w-0 wrap-anywhere">
            <h2 id={nameId} className="text-row-title">
              {person.name}
            </h2>
            <p className="text-14 text-text-secondary-on-soft">รหัส {person.code}</p>
            {/* Only the exception carries a badge: nearly everyone in the list is active. */}
            {person.status === 'inactive' && (
              <Badge variant="closed" className="mt-1">
                {STATUS_LABELS.inactive}
              </Badge>
            )}
          </div>
          <div className="min-w-0 text-15 wrap-anywhere">
            <p>{person.position}</p>
            <p className="text-text-secondary-on-soft">{person.department ?? 'ไม่สังกัดกลุ่มงาน'}</p>
          </div>
        </div>
        <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-brand-primary" />
        {/* One link named by the person covers the row. */}
        <Link
          to={`/design/staff/${person.code}`}
          aria-labelledby={nameId}
          className="absolute inset-0 rounded-18"
        />
      </div>
    </li>
  );
}
