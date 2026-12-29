import type { TaskStatus } from '@shared/schemas/tasks';
import { Badge } from '@/components/ui/badge';
import { TASK_STATUS_LABELS } from '@/lib/task-status';

const VARIANTS = {
  draft: 'attention',
  confirmed: 'default',
  cancelled: 'closed',
} as const satisfies Record<TaskStatus, unknown>;

export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  return <Badge variant={VARIANTS[status]}>{TASK_STATUS_LABELS[status]}</Badge>;
}
