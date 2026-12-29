import type { TaskStatus } from '@shared/schemas/tasks';

/** What the screen calls each status of a Task. Both the Schedule and the history show it. */
export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  draft: 'ร่าง',
  confirmed: 'ยืนยันแล้ว',
  cancelled: 'ยกเลิก',
};
