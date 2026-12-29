import { Badge } from '@/components/ui/badge';
import type { TaskStatus } from '@shared/schemas/tasks';

const LABELS = {
  draft: { label: 'ร่าง', variant: 'attention' },
  confirmed: { label: 'ยืนยันแล้ว', variant: 'default' },
  cancelled: { label: 'ยกเลิก', variant: 'closed' },
} as const satisfies Record<TaskStatus, unknown>;

export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  const { label, variant } = LABELS[status];
  return <Badge variant={variant}>{label}</Badge>;
}
