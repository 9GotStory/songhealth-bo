import { attachmentResponseSchema, type Attachment } from '@shared/schemas/attachments';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient, apiErrorFrom, parseApiResponse } from '@/lib/api';
import { taskQueryOptions } from './queries';

export const addressOfAttachment = (taskId: number, { id }: Attachment) =>
  apiClient.api.tasks[':id'].attachments[':attachmentId'].$path({
    param: { id: String(taskId), attachmentId: String(id) },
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
    mutationFn: (file: File) => sendFile(taskId, file),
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

/**
 * Finds out whether a file can be opened, because neither a link nor a picture tells the page why it
 * failed. Fails with the reason when it cannot.
 */
export function useCheckAttachment(taskId: number) {
  return useMutation({
    mutationFn: async (attachment: Attachment) => {
      const response = await fetch(addressOfAttachment(taskId, attachment));
      if (!response.ok) {
        throw await apiErrorFrom(response);
      }
      // The headers are enough.
      await response.body?.cancel();
    },
  });
}
