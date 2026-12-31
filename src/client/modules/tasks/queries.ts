import {
  attachmentLinkResponseSchema,
  attachmentResponseSchema,
  type Attachment,
  type RemovedAttachment,
} from '@shared/schemas/attachments';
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
import { startLineWindow, type LineWindow } from '@/lib/line';
import { lineConfigQueryOptions } from '../auth';
import { staffDirectoryQueryOptions } from '../staff';
import { readyToSend } from './picture-file';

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

async function changeTaskStatus({ id, updatedAt }: TaskDetails, action: StatusAction) {
  const response = await apiClient.api.tasks[':id'].status.$put({
    param: { id: String(id) },
    json: { status: STATUS_AFTER[action], updatedAt },
  });
  if (!response.ok) {
    throw await apiErrorFrom(response);
  }
  return readTask(await response.json());
}

async function deleteTask({ id, updatedAt, attachments }: TaskDetails) {
  const response = await apiClient.api.tasks[':id'].$delete({
    param: { id: String(id) },
    query: { updatedAt, fileCount: String(attachments.length) },
  });
  if (!response.ok) {
    throw await apiErrorFrom(response);
  }
}

/** Changes the status of a Task or deletes it, as this person saw it. */
export function useActOnTask(id: number) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ action, task }: { action: PageAction; task: TaskDetails }) =>
      action === 'delete' ? deleteTask(task) : changeTaskStatus(task, action),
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

const attachmentParam = (taskId: number, { id }: Pick<Attachment, 'id'>) => ({
  id: String(taskId),
  attachmentId: String(id),
});

export const addressOfAttachment = (taskId: number, attachment: Attachment) =>
  apiClient.api.tasks[':id'].attachments[':attachmentId'].$path({
    param: attachmentParam(taskId, attachment),
  });

async function sendFile(taskId: number, file: File): Promise<Attachment> {
  const response = await apiClient.api.tasks[':id'].attachments.$post(
    { param: { id: String(taskId) }, query: { fileName: file.name } },
    { init: { body: file } },
  );
  if (!response.ok) {
    throw await apiErrorFrom(response);
  }
  return parseApiResponse(attachmentResponseSchema, await response.json()).attachment;
}

/** Sends files one after another, in the order they were given, and shows each as soon as it is there. */
export function useSendFile(taskId: number) {
  const queryClient = useQueryClient();
  const { queryKey } = taskQueryOptions(taskId);

  return useMutation({
    scope: { id: `attachments of ${taskId}` },
    mutationFn: async (file: File) => sendFile(taskId, await readyToSend(file)),
    onSuccess: (attachment) => {
      queryClient.setQueryData(
        queryKey,
        (task) =>
          task && {
            ...task,
            attachments: [...task.attachments.filter(({ id }) => id !== attachment.id), attachment],
          },
      );
      // The months count the files, and the history tells of this one.
      void queryClient.invalidateQueries();
    },
    // What the Task takes may have changed: it is cancelled, full or gone, or a Role Grant is.
    onError: () => void queryClient.invalidateQueries({ queryKey }),
  });
}

/** Takes a file out of the Task, which stops showing it at once. */
export function useTakeOutFile(taskId: number) {
  const queryClient = useQueryClient();
  const { queryKey } = taskQueryOptions(taskId);

  return useMutation({
    mutationFn: async (attachment: Attachment) => {
      const response = await apiClient.api.tasks[':id'].attachments[':attachmentId'].$delete({
        param: attachmentParam(taskId, attachment),
      });
      if (!response.ok) {
        throw await apiErrorFrom(response);
      }
    },
    onSuccess: (_nothing, { id: removedId }) => {
      queryClient.setQueryData(
        queryKey,
        (task) =>
          task && { ...task, attachments: task.attachments.filter(({ id }) => id !== removedId) },
      );
      // As for a file that was sent.
      void queryClient.invalidateQueries();
    },
    // Someone else may have taken it out or cancelled the Task, or a Role Grant is gone.
    onError: () => void queryClient.invalidateQueries({ queryKey }),
  });
}

/** Brings a file back to the Task, in the place that it had. */
export function useRestoreFile(taskId: number) {
  const queryClient = useQueryClient();
  const { queryKey } = taskQueryOptions(taskId);

  return useMutation({
    mutationFn: async (removed: RemovedAttachment) => {
      const response = await apiClient.api.tasks[':id'].attachments[':attachmentId'].restore.$post({
        param: attachmentParam(taskId, removed),
      });
      if (!response.ok) {
        throw await apiErrorFrom(response);
      }
      return parseApiResponse(attachmentResponseSchema, await response.json()).attachment;
    },
    onSuccess: (attachment) => {
      const isOther = ({ id }: { id: number }) => id !== attachment.id;
      queryClient.setQueryData(
        queryKey,
        (task) =>
          task && {
            ...task,
            // The API gives them in this order too.
            attachments: [...task.attachments.filter(isOther), attachment].toSorted(
              (one, other) => one.id - other.id,
            ),
            removedAttachments: task.removedAttachments.filter(isOther),
          },
      );
      // As for a file that was sent.
      void queryClient.invalidateQueries();
    },
    // It may be gone for good or restored by someone else, or the Task is full, cancelled or gone.
    onError: () => void queryClient.invalidateQueries({ queryKey }),
  });
}

/** Someone deleted the file in Google Drive itself, so only its name is left. */
export const isMissingInDrive = (error: unknown) => hasErrorCode(error, 'ATTACHMENT_NOT_IN_DRIVE');

/**
 * Finds out whether a file can be opened, because neither a link nor a picture tells the page why it
 * failed. Fails with the reason when it cannot.
 */
export function useCheckAttachment(taskId: number) {
  return useMutation({
    mutationFn: async (attachment: Attachment) => {
      const response = await apiClient.api.tasks[':id'].attachments[':attachmentId'].$get({
        param: attachmentParam(taskId, attachment),
      });
      if (!response.ok) {
        throw await apiErrorFrom(response);
      }
      // The headers are enough.
      await response.body?.cancel();
    },
  });
}

/**
 * Starts LIFF behind the page while `isNeeded`, once for as long as the page is open. Returns a way to
 * wait for it, which starts it again if it did not start.
 */
export function useLineWindow(isNeeded: boolean): () => Promise<LineWindow> {
  const queryClient = useQueryClient();
  const queryKey = ['line-window'] as const;
  const { refetch } = useQuery({
    queryKey,
    enabled: isNeeded,
    // Nothing that happens to a Task makes LIFF start again.
    staleTime: 'static',
    gcTime: Infinity,
    queryFn: async () => {
      const { liffId } = await queryClient.fetchQuery(lineConfigQueryOptions);
      return startLineWindow(liffId);
    },
  });

  return async () => {
    // As it is now, not as it was when the page was last drawn.
    const known = queryClient.getQueryData<LineWindow>(queryKey);
    if (known?.hasStarted) {
      return known;
    }
    const result = await refetch({ cancelRefetch: false, throwOnError: true });
    return result.data!;
  };
}

/**
 * Gets an Attachment Link, for a browser that holds no session, and waits until LINE can open it. Fails
 * as opening the file would.
 */
export function useLinkForOutside(taskId: number, lineWindow: () => Promise<LineWindow>) {
  return useMutation({
    mutationFn: async (attachment: Attachment) => {
      const response = await apiClient.api.tasks[':id'].attachments[':attachmentId'].links.$post({
        param: attachmentParam(taskId, attachment),
      });
      if (!response.ok) {
        throw await apiErrorFrom(response);
      }
      const { path } = parseApiResponse(attachmentLinkResponseSchema, await response.json());
      return { path, line: await lineWindow() };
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
