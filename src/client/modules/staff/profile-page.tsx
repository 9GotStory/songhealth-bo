import type { LineBindingSummary } from '@shared/schemas/auth';
import type { StaffProfile } from '@shared/schemas/staff';
import { useQuery } from '@tanstack/react-query';
import { Fact, FactList } from '@/components/fact-list';
import { PageHeader } from '@/components/page-header';
import { ListSkeleton, LoadError } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { failureAdvice } from '@/lib/api';
import { formatThaiDate } from '@/lib/thai-date';
import { myProfileQueryOptions } from './queries';
import { ROLE_LABELS } from './role-labels';

export function ProfilePage() {
  const profile = useQuery(myProfileQueryOptions);

  return (
    <>
      <PageHeader title="ข้อมูลของฉัน" lead="ถ้าข้อมูลไม่ถูกต้อง แจ้ง admin ให้แก้ไข" />
      {profile.data ? (
        <ProfileCard {...profile.data} />
      ) : profile.isError ? (
        <LoadError
          title="โหลดข้อมูลของฉันไม่สำเร็จ"
          retryLabel="โหลดข้อมูลอีกครั้ง"
          onRetry={() => void profile.refetch()}
        >
          {failureAdvice(profile.error)}
        </LoadError>
      ) : (
        <ListSkeleton label="กำลังโหลดข้อมูลของฉัน" />
      )}
    </>
  );
}

interface ProfileCardProps {
  profile: StaffProfile;
  lineBinding: LineBindingSummary | null;
}

function ProfileCard({ profile, lineBinding }: ProfileCardProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>ข้อมูลบุคลากร</CardTitle>
      </CardHeader>
      <CardContent>
        <FactList>
          <Fact term="ชื่อ">{profile.name}</Fact>
          <Fact term="รหัสบุคลากร">{profile.code}</Fact>
          <Fact term="กลุ่มงาน">{profile.department ?? 'ไม่สังกัดกลุ่มงาน'}</Fact>
          <Fact term="ตำแหน่งจริง">{profile.position}</Fact>
          <Fact term="ตำแหน่งที่ได้รับมอบหมาย">
            {profile.assignedPositions.length > 0 ? profile.assignedPositions : 'ไม่มี'}
          </Fact>
          <Fact term="ประเภทบุคลากร">{profile.employmentType}</Fact>
          <Fact term="วันเกิด">
            {profile.birthDate ? formatThaiDate(profile.birthDate) : 'ยังไม่มีในระบบ'}
          </Fact>
          <Fact term="บัญชี LINE">
            {lineBinding ? lineBinding.displayName || 'ผูกแล้ว' : 'ยังไม่ได้ผูก'}
          </Fact>
          <Fact term="สิทธิ์เสริม">
            {profile.roles.length > 0 ? (
              <ul className="flex flex-wrap gap-2">
                {profile.roles.map((role) => (
                  <li key={role}>
                    <Badge>{ROLE_LABELS[role]}</Badge>
                  </li>
                ))}
              </ul>
            ) : (
              'ไม่มี'
            )}
          </Fact>
        </FactList>
      </CardContent>
    </Card>
  );
}
