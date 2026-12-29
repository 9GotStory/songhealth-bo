import {
  locationListResponseSchema,
  monthScheduleResponseSchema,
  newTaskResponseSchema,
  taskResponseSchema,
  type MonthSchedule,
  type NewTask,
  type TaskAction,
  type TaskDetails,
  type TaskStatus,
} from '@shared/schemas/tasks';
import { queryOptions, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { apiClient, apiErrorFrom, hasErrorCode, parseApiResponse } from '@/lib/api';
import { staffDirectoryQueryOptions } from '../staff';

/** The Schedule of one month, as in `2026-12`. */
export const monthScheduleQueryOptions = (month: string) =>
  queryOptions({
    queryKey: ['tasks', month] as const,
    // There is no button to update it, so opening the page and coming back to the tab always do.
    staleTime: 0,
    queryFn: async (): Promise<MonthSchedule> => {
      const response = await apiClient.api.tasks.$get({ query: { month } });
      if (!response.ok) {
        throw await apiErrorFrom(response);
      }
      return parseApiResponse(monthScheduleResponseSchema, await response.json());
    },
  });

const readTask = (body: unknown) => parseApiResponse(taskResponseSchema, body).task;

export const taskQueryOptions = (id: number) =>
  queryOptions({
    queryKey: ['task', id] as const,
    // As for the Schedule.
    staleTime: 0,
    queryFn: async (): Promise<TaskDetails> => {
      const response = await apiClient.api.tasks[':id'].$get({ param: { id: String(id) } });
      if (!response.ok) {
        throw await apiErrorFrom(response);
      }
      return readTask(await response.json());
    },
  });

/** Locations to suggest, the most used first. */
export const locationsQueryOptions = queryOptions({
  queryKey: ['task-locations'] as const,
  queryFn: async (): Promise<string[]> => {
    const response = await apiClient.api.tasks.locations.$get();
    if (!response.ok) {
      throw await apiErrorFrom(response);
    }
    return parseApiResponse(locationListResponseSchema, await response.json()).locations;
  },
});

/** The API refused because someone chosen for the Task no longer works here. */
export const isAssigneeRefusal = (error: unknown) => hasErrorCode(error, 'ASSIGNEE_UNAVAILABLE');

/** The API refused because the Task is no longer the one that the person had before them. */
export const isStaleRefusal = (error: unknown) => hasErrorCode(error, 'CHANGED_MEANWHILE');

/** Adds a Task, or edits `current` as this person saw it. Gives the id. */
export function useSaveTask(current?: TaskDetails) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (task: NewTask): Promise<number> => {
      if (!current) {
        const response = await apiClient.api.tasks.$post({ json: task });
        if (!response.ok) {
          throw await apiErrorFrom(response);
        }
        return parseApiResponse(newTaskResponseSchema, await response.json()).id;
      }
      const { id, updatedAt } = current;
      const response = await apiClient.api.tasks[':id'].$put({
        param: { id: String(id) },
        json: { ...task, updatedAt },
      });
      if (!response.ok) {
        throw await apiErrorFrom(response);
      }
      showTask(queryClient, readTask(await response.json()));
      return id;
    },
    // The months, the locations and the history all change. Each loads again when it is next shown.
    onSuccess: () => {
      void queryClient.invalidateQueries();
    },
    onError: (error) => {
      if (isAssigneeRefusal(error)) {
        void queryClient.invalidateQueries({ queryKey: staffDirectoryQueryOptions.queryKey });
      }
    },
  });
}

const STATUS_AFTER = {
  confirm: 'confirmed',
  cancel: 'cancelled',
  restore: 'confirmed',
} satisfies Partial<Record<TaskAction, TaskStatus>>;

export type StatusAction = keyof typeof STATUS_AFTER;

export function useChangeTaskStatus(id: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ action, updatedAt }: { action: StatusAction; updatedAt: string }) => {
      const response = await apiClient.api.tasks[':id'].status.$put({
        param: { id: String(id) },
        json: { status: STATUS_AFTER[action], updatedAt },
      });
      if (!response.ok) {
        throw await apiErrorFrom(response);
      }
      return readTask(await response.json());
    },
    // As for saving.
    onSuccess: (task) => {
      showTask(queryClient, task);
      void queryClient.invalidateQueries();
    },
    onError: (error) => {
      // A Role Grant that went, or a Task that did, takes the buttons with it. A newer Task waits
      // for the person to ask for it.
      if (!isStaleRefusal(error)) {
        void queryClient.invalidateQueries({ queryKey: taskQueryOptions(id).queryKey });
      }
    },
  });
}

/** Keeps what a change answered, so its page shows it at once. */
const showTask = (queryClient: QueryClient, task: TaskDetails) =>
  queryClient.setQueryData(taskQueryOptions(task.id).queryKey, task);
