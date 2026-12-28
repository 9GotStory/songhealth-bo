import type { StaffListEntry, StaffRecord } from '@shared/schemas/staff';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Route, Routes, useLocation, useParams } from 'react-router';
import { NotFoundPage } from '@/components/not-found-page';
import { Notice } from '@/components/notice';
import { PageHeader } from '@/components/page-header';
import { ListSkeleton, LoadError } from '@/components/states';
import { ApiError, failureAdvice } from '@/lib/api';
import { focusOnMount } from '@/lib/focus';
import {
  categoriesQueryOptions,
  staffListQueryOptions,
  staffRecordQueryOptions,
  useChangeRole,
  useChangeStaff,
} from './queries';
import { activeAdmins } from './last-admin';
import { RoleGrantsCard } from './role-grants-card';
import { GRANT_NAMES } from './role-labels';
import { StaffForm, type FormChoices } from './staff-form';
import { StaffListPage } from './staff-list-page';
import { staffName } from './staff-name';
import { STATUS_LABELS } from './staff-status';
import { StaffStatusCard } from './staff-status-card';

interface StaffPagesProps {
  /** What another Module adds to the page of one Staff. */
  accountCard?: (staff: { id: number; name: string }) => ReactNode;
}

/** Everything an admin does with Staff, for a route at `/staff/*`. */
export function StaffPages({ accountCard }: StaffPagesProps) {
  return (
    <Routes>
      <Route index element={<StaffListPage />} />
      <Route path="new" element={<NewStaffPage />} />
      <Route path=":id" element={<EditStaffPage accountCard={accountCard} />} />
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

function EditStaffPage({ accountCard }: StaffPagesProps) {
  const { id = '' } = useParams();
  return /^[1-9]\d*$/.test(id) ? (
    <EditStaff id={Number(id)} accountCard={accountCard} />
  ) : (
    <NotFoundPage />
  );
}

function EditStaff({ id, accountCard }: StaffPagesProps & { id: number }) {
  const person = useQuery(staffRecordQueryOptions(id));

  if (person.error instanceof ApiError && person.error.status === 404) {
    return <NotFoundPage />;
  }
  return (
    <>
      <FormHeader title="แก้ไขบุคลากร" />
      {person.data ? (
        <EditStaffForm person={person.data} accountCard={accountCard} />
      ) : person.isError ? (
        <FormLoadError error={person.error} onRetry={() => void person.refetch()} />
      ) : (
        <FormLoading />
      )}
    </>
  );
}

function EditStaffForm({ person, accountCard }: StaffPagesProps & { person: StaffRecord }) {
  const change = useChangeStaff();
  const changeRole = useChangeRole(person.id);
  const isChanging = change.isPending || changeRole.isPending;
  const name = staffName(person);
  // The page works without the list. The API refuses to lose the last admin either way.
  const admins = activeAdmins(useQuery(staffListQueryOptions).data ?? []);
  const otherAdmins = admins.some(({ id }) => id === person.id) ? admins.length - 1 : undefined;

  return (
    <WithFormChoices>
      {(choices) => (
        <>
          {change.data && (
            <Notice
              // The status card below is a sibling with the status as its key, so this one must differ.
              key={`changed-to-${change.data.status}`}
              tone="success"
              title={`เปลี่ยน ${name} เป็น${STATUS_LABELS[change.data.status]}แล้ว`}
              ref={focusOnMount}
            />
          )}
          {changeRole.isSuccess && (
            <Notice
              tone="success"
              title={
                changeRole.variables.action === 'grant'
                  ? `ให้${GRANT_NAMES[changeRole.variables.role]} กับ ${name} แล้ว`
                  : `ถอน${GRANT_NAMES[changeRole.variables.role]} ของ ${name} แล้ว`
              }
              ref={focusOnMount}
            />
          )}
          <StaffForm {...choices} person={person} />
          <RoleGrantsCard
            name={name}
            person={person}
            otherAdmins={otherAdmins}
            onChange={(roleChange) => {
              // Only the last thing that happened is told.
              change.reset();
              changeRole.mutate(roleChange);
            }}
            changing={changeRole.isPending ? changeRole.variables : undefined}
            disabled={isChanging}
            error={changeRole.error}
          />
          {accountCard?.({ id: person.id, name })}
          <StaffStatusCard
            // Someone who left and came back is asked about from the start.
            key={person.status}
            name={name}
            status={person.status}
            otherAdmins={otherAdmins}
            onChange={(status) => {
              changeRole.reset();
              change.mutate({ id: person.id, change: { status } });
            }}
            isChanging={change.isPending}
            disabled={isChanging}
            error={change.error}
          />
        </>
      )}
    </WithFormChoices>
  );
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
