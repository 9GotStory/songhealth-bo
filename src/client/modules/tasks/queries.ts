import {
  locationListResponseSchema,
  monthScheduleResponseSchema,
  newTaskResponseSchema,
  taskResponseSchema,
  type MonthSchedule,
  type NewTask,
  type TaskDetails,
} from '@shared/schemas/tasks';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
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
      return parseApiResponse(taskResponseSchema, await response.json()).task;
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

/** Gives the id of the new Task. */
export function useAddTask() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (task: NewTask): Promise<number> => {
      const response = await apiClient.api.tasks.$post({ json: task });
      if (!response.ok) {
        throw await apiErrorFrom(response);
      }
      return parseApiResponse(newTaskResponseSchema, await response.json()).id;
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
