import {
  STATUS_AFTER,
  locationListResponseSchema,
  monthScheduleResponseSchema,
  newTaskResponseSchema,
  taskResponseSchema,
  type MonthSchedule,
  type NewTask,
  type StatusAction,
  type TaskDetails,
} from '@shared/schemas/tasks';
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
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

/**
 * A Task to fill a form from. The form keeps the one that it opened with, and only the person asks for
 * a newer one.
 */
export function useTaskForForm(id: number) {
  const { data, error, refetch, isFetchedAfterMount } = useQuery({
    ...taskQueryOptions(id),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  return {
    // What an earlier page left behind may be old by now.
    task: isFetchedAfterMount ? data : undefined,
    /** Good enough to name the Task until it has loaded. */
    title: data?.title,
    error,
    refetch,
  };
}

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

async function addTask(task: NewTask): Promise<{ id: number }> {
  const response = await apiClient.api.tasks.$post({ json: task });
  if (!response.ok) {
    throw await apiErrorFrom(response);
  }
  return parseApiResponse(newTaskResponseSchema, await response.json());
}

async function editTask({ id, updatedAt }: TaskDetails, task: NewTask): Promise<TaskDetails> {
  const response = await apiClient.api.tasks[':id'].$put({
    param: { id: String(id) },
    json: { ...task, updatedAt },
  });
  if (!response.ok) {
    throw await apiErrorFrom(response);
  }
  return readTask(await response.json());
}

/** Adds a Task, or edits `current` as this person saw it. */
export function useSaveTask(current?: TaskDetails) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (task: NewTask): Promise<{ id: number } | TaskDetails> =>
      current ? editTask(current, task) : addTask(task),
    onSuccess: (saved) => loadAgain(queryClient, 'title' in saved ? saved : undefined),
    onError: (error) => {
      if (isAssigneeRefusal(error)) {
        void queryClient.invalidateQueries({ queryKey: staffDirectoryQueryOptions.queryKey });
      }
    },
  });
}

/** Everything done with a Task from its own page. */
export type PageAction = StatusAction | 'delete';

async function changeTaskStatus(id: number, action: StatusAction, updatedAt: string) {
  const response = await apiClient.api.tasks[':id'].status.$put({
    param: { id: String(id) },
    json: { status: STATUS_AFTER[action], updatedAt },
  });
  if (!response.ok) {
    throw await apiErrorFrom(response);
  }
  return readTask(await response.json());
}

async function deleteTask(id: number, updatedAt: string) {
  const response = await apiClient.api.tasks[':id'].$delete({
    param: { id: String(id) },
    query: { updatedAt },
  });
  if (!response.ok) {
    throw await apiErrorFrom(response);
  }
}

/** Changes the status of a Task or deletes it, as this person saw it. */
export function useActOnTask(id: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ action, updatedAt }: { action: PageAction; updatedAt: string }) =>
      action === 'delete' ? deleteTask(id, updatedAt) : changeTaskStatus(id, action, updatedAt),
    onSuccess: (task) => {
      if (task) {
        loadAgain(queryClient, task);
      } else {
        // No month that is still known may show it. One that was opened in the meantime loads again
        // with the rest, but the page of the Task must not ask for what is gone.
        queryClient.removeQueries({ queryKey: ['tasks'], type: 'inactive' });
        void queryClient.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'task' });
      }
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

/**
 * The months, the locations and the history all change with a Task. Each loads again when it is next
 * shown. The page of the Task has what the API answered at once.
 */
function loadAgain(queryClient: QueryClient, task?: TaskDetails) {
  if (task) {
    queryClient.setQueryData(taskQueryOptions(task.id).queryKey, task);
  }
  void queryClient.invalidateQueries();
}
