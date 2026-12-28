import { roleSchema, type Role, type StaffRecord } from '@shared/schemas/staff';
import { ConfirmStep } from '@/components/confirm-step';
import { Notice } from '@/components/notice';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { focusOnMount } from '@/lib/focus';
import { adminChangeAdvice, lastAdminReason, LEAVES_ONE_ADMIN } from './last-admin';
import { GRANT_NAMES, ROLE_LABELS } from './role-labels';
import type { RoleChange } from './queries';

/** What each Role Grant lets a person do, and what they lose with it. */
const EFFECTS: Record<Role, { gives: string; loses: string }> = {
  admin: {
    gives: 'จัดการบุคลากร สิทธิ์ และการตั้งค่า',
    loses: 'คนนี้จะใช้หน้าของ admin ไม่ได้ทันที',
  },
  schedule_manager: {
    gives: 'แก้ไข ยกเลิก หรือลบงานของทุกคน',
    loses: 'คนนี้จะแก้งานของคนอื่นไม่ได้ทันที',
  },
};

interface RoleGrantsCardProps {
  name: string;
  person: Pick<StaffRecord, 'roles' | 'status'>;
  /** How many others are an admin, for someone who counts as one. Left out while nobody knows. */
  otherAdmins?: number;
  /** Asks for the change. What follows a success is up to the page. */
  onChange: (change: RoleChange) => void;
  /** The change under way. */
  changing?: RoleChange;
  /** While anything about this person is being changed. */
  disabled: boolean;
  /** Why the last change did not happen. */
  error: Error | null;
}

export function RoleGrantsCard({
  name,
  person,
  otherAdmins,
  onChange,
  changing,
  disabled,
  error,
}: RoleGrantsCardProps) {
  return (
    <Card className="mt-6 max-w-3xl p-5 sm:p-7">
      <h2 className="text-card-title">สิทธิ์เสริม</h2>
      <p className="mt-1 max-w-[65ch] text-text-secondary">
        {person.status === 'active'
          ? 'ให้ได้หลายสิทธิ์ต่อคน และมีผลทันทีโดยไม่ต้องเข้าใช้ใหม่'
          : 'คนนี้ไม่ปฏิบัติงาน สิทธิ์จะใช้ได้เมื่อเปลี่ยนกลับเป็นปฏิบัติงานอยู่'}
      </p>
      {error && (
        <div className="mt-4">
          <Notice tone="error" title="ยังเปลี่ยนสิทธิ์ไม่ได้" ref={focusOnMount}>
            {adminChangeAdvice(error)}
          </Notice>
        </div>
      )}
      <ul className="mt-4 divide-y border-t">
        {roleSchema.options.map((role) => {
          const isHeld = person.roles.includes(role);
          const underWay = changing?.role === role ? changing.action : undefined;
          return (
            <li key={role} className="space-y-3 py-5 last:pb-0">
              <div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <h3 className="text-row-title">{ROLE_LABELS[role]}</h3>
                  {isHeld && <Badge>มีสิทธิ์นี้</Badge>}
                </div>
                <p className="text-15 text-text-secondary">{EFFECTS[role].gives}</p>
              </div>
              {!isHeld ? (
                <Button
                  variant="outline"
                  disabled={disabled}
                  onClick={() => onChange({ role, action: 'grant' })}
                >
                  {underWay === 'grant' ? 'กำลังให้สิทธิ์…' : `ให้${GRANT_NAMES[role]}`}
                </Button>
              ) : role === 'admin' && otherAdmins === 0 ? (
                <p className="max-w-[65ch] font-medium">{lastAdminReason('ถอนสิทธิ์')}</p>
              ) : (
                <ConfirmStep
                  action={`ถอน${GRANT_NAMES[role]}`}
                  question={[
                    `ถอน${GRANT_NAMES[role]} ของ ${name}`,
                    EFFECTS[role].loses,
                    ...(role === 'admin' && otherAdmins === 1 ? [LEAVES_ONE_ADMIN] : []),
                  ].join(' ')}
                  cancelLabel="ยกเลิกการถอน"
                  pendingLabel="กำลังถอนสิทธิ์…"
                  isPending={underWay === 'revoke'}
                  disabled={disabled}
                  onConfirm={() => onChange({ role, action: 'revoke' })}
                />
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
