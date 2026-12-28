import type { StaffDirectoryEntry } from '@shared/schemas/staff';
import { useQuery } from '@tanstack/react-query';
import { PeopleDrawing } from '@/components/illustrations';
import { PageHeader } from '@/components/page-header';
import { PlainRow } from '@/components/row-link';
import { EmptyState, ListSkeleton, LoadError } from '@/components/states';
import { failureAdvice } from '@/lib/api';
import { formatThaiBirthday } from '@/lib/thai-date';
import { staffDirectoryQueryOptions } from './queries';
import { StaffFinder } from './staff-finder';

export function DirectoryPage() {
  const directory = useQuery(staffDirectoryQueryOptions);

  return (
    <>
      <PageHeader title="ทำเนียบบุคลากร" lead="บุคลากรที่ปฏิบัติงานอยู่ทั้งหมด" />
      {directory.data ? (
        <Directory staff={directory.data} />
      ) : directory.isError ? (
        <LoadError
          title="โหลดทำเนียบบุคลากรไม่สำเร็จ"
          retryLabel="โหลดทำเนียบอีกครั้ง"
          onRetry={() => void directory.refetch()}
        >
          {failureAdvice(directory.error)}
        </LoadError>
      ) : (
        <ListSkeleton label="กำลังโหลดทำเนียบบุคลากร" />
      )}
    </>
  );
}

function Directory({ staff }: { staff: StaffDirectoryEntry[] }) {
  if (staff.length === 0) {
    return (
      <EmptyState title="ยังไม่มีบุคลากรในทำเนียบ" drawing={<PeopleDrawing />}>
        เมื่อ admin เพิ่มบุคลากรแล้ว รายชื่อจะแสดงที่นี่
      </EmptyState>
    );
  }
  return (
    <StaffFinder
      staff={staff}
      departments={departmentsOf(staff)}
      searchHint="ชื่อ หรือตำแหน่ง"
      searched={({ name, position, assignedPositions }) => [name, position, ...assignedPositions]}
      advice="ลองพิมพ์คำค้นให้สั้นลง หรือเลือกกลุ่มงานอื่น"
      row={(person) => <PersonRow person={person} />}
    />
  );
}

/** Each one that somebody belongs to, once, in the order the directory follows. */
function departmentsOf(staff: StaffDirectoryEntry[]) {
  const names = new Map<number, string>();
  for (const { departmentId, department } of staff) {
    if (departmentId !== null && department !== null) {
      names.set(departmentId, department);
    }
  }
  return [...names].map(([id, name]) => ({ id, name }));
}

function PersonRow({ person }: { person: StaffDirectoryEntry }) {
  const { name, department, position, assignedPositions, birthday } = person;

  return (
    <PlainRow
      title={name}
      details={
        <>
          <p>{position}</p>
          {assignedPositions.length > 0 && (
            <p>ตำแหน่งที่ได้รับมอบหมาย: {assignedPositions.join(', ')}</p>
          )}
          <p className="text-text-secondary">{department ?? 'ไม่สังกัดกลุ่มงาน'}</p>
        </>
      }
    >
      {birthday && (
        <p className="text-14 text-text-secondary">วันเกิด {formatThaiBirthday(birthday)}</p>
      )}
    </PlainRow>
  );
}
