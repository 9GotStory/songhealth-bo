import type { Category, StaffListEntry, StaffRecord } from '@shared/schemas/staff';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Route, Routes, useLocation, useParams } from 'react-router';
import { NotFoundPage } from '@/components/not-found-page';
import { Notice } from '@/components/notice';
import { PageHeader } from '@/components/page-header';
import { ListSkeleton, LoadError } from '@/components/states';
import { ApiError, failureAdvice } from '@/lib/api';
import {
  categoriesQueryOptions,
  staffListQueryOptions,
  staffRecordQueryOptions,
  useChangeStaff,
} from './queries';
import { StaffForm } from './staff-form';
import { StaffListPage } from './staff-list-page';
import { staffName } from './staff-name';
import { STATUS_LABELS } from './staff-status';
import { StaffStatusCard } from './staff-status-card';

/** Everything an admin does with Staff, for a route at `/staff/*`. */
export function StaffPages() {
  return (
    <Routes>
      <Route index element={<StaffListPage />} />
      <Route path="new" element={<NewStaffPage />} />
      <Route path=":id" element={<EditStaffPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

function NewStaffPage() {
  return (
    <>
      <FormHeader title="เพิ่มบุคลากร" />
      <WithFormChoices>{(choices) => <StaffForm {...choices} />}</WithFormChoices>
    </>
  );
}

function EditStaffPage() {
  const { id = '' } = useParams();
  return /^[1-9]\d*$/.test(id) ? <EditStaff id={Number(id)} /> : <NotFoundPage />;
}

function EditStaff({ id }: { id: number }) {
  const person = useQuery(staffRecordQueryOptions(id));

  if (person.error instanceof ApiError && person.error.status === 404) {
    return <NotFoundPage />;
  }
  return (
    <>
      <FormHeader title="แก้ไขบุคลากร" />
      {person.data ? (
        <EditStaffForm person={person.data} />
      ) : person.isError ? (
        <FormLoadError error={person.error} onRetry={() => void person.refetch()} />
      ) : (
        <FormLoading />
      )}
    </>
  );
}

function EditStaffForm({ person }: { person: StaffRecord }) {
  const change = useChangeStaff();
  const name = staffName(person);

  return (
    <WithFormChoices>
      {(choices) => (
        <>
          {change.data && (
            <Notice
              key={change.data.status}
              tone="success"
              title={`เปลี่ยน ${name} เป็น${STATUS_LABELS[change.data.status]}แล้ว`}
              ref={focusOnMount}
            />
          )}
          <StaffForm {...choices} person={person} />
          <StaffStatusCard
            // Someone who left and came back is asked about from the start.
            key={person.status}
            name={name}
            status={person.status}
            onChange={(status) => change.mutate({ id: person.id, change: { status } })}
            isChanging={change.isPending}
            error={change.error}
          />
        </>
      )}
    </WithFormChoices>
  );
}

const focusOnMount = (element: HTMLElement | null) => element?.focus();

interface FormChoices {
  departments: Category[];
  employmentTypes: Category[];
  positions: string[];
}

/** Loads what the form offers to choose from. */
function WithFormChoices({ children }: { children: (choices: FormChoices) => ReactNode }) {
  const departments = useQuery(categoriesQueryOptions('departments'));
  const employmentTypes = useQuery(categoriesQueryOptions('employment-types'));
  // Its positions are suggestions only, so the form neither waits for it nor needs it.
  const staff = useQuery(staffListQueryOptions);
  const failed = [departments, employmentTypes].filter((query) => query.isError);

  if (departments.data && employmentTypes.data) {
    return children({
      departments: departments.data,
      employmentTypes: employmentTypes.data,
      positions: positionsInUse(staff.data ?? []),
    });
  }
  return failed.length > 0 ? (
    <FormLoadError
      error={failed[0]?.error}
      onRetry={() => failed.forEach((query) => void query.refetch())}
    />
  ) : (
    <FormLoading />
  );
}

function positionsInUse(staff: StaffListEntry[]): string[] {
  const titles = staff
    .filter(({ status }) => status === 'active')
    .flatMap(({ position, assignedPositions }) => [position, ...assignedPositions]);
  return [...new Set(titles)].sort((a, b) => a.localeCompare(b, 'th'));
}

function FormHeader({ title }: { title: string }) {
  const { search: filters } = useLocation();
  return <PageHeader title={title} back={{ to: `/staff${filters}`, label: 'บุคลากร' }} />;
}

const FormLoading = () => <ListSkeleton label="กำลังโหลดข้อมูลบุคลากร" />;

function FormLoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <LoadError title="โหลดข้อมูลบุคลากรไม่สำเร็จ" retryLabel="โหลดข้อมูลอีกครั้ง" onRetry={onRetry}>
      {failureAdvice(error)}
    </LoadError>
  );
}
