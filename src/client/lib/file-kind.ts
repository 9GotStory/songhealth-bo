import type { FileKind } from '@shared/schemas/attachments';

/** What the screen calls each kind of file. The page of a Task and the history both show it. */
export const FILE_KIND_LABELS: Record<FileKind, string> = {
  image: 'รูป',
  pdf: 'PDF',
  word: 'Word',
  excel: 'Excel',
  powerpoint: 'PowerPoint',
};

/** The size of a file, counted as its limit is and as Windows does. */
export const sizeInWords = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
