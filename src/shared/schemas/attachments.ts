import { z } from 'zod';

/** The most files that one Task takes. */
export const ATTACHMENTS_PER_TASK = 10;

/** The largest file. The database has the same limit. */
export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;

const FILE_NAME_MAX_LENGTH = 255;

/** The types of file that a Task takes, with how the name of each may end. */
export const FILE_TYPES = [
  { kind: 'image', mimeType: 'image/jpeg', endings: ['jpg', 'jpeg'] },
  { kind: 'image', mimeType: 'image/png', endings: ['png'] },
  { kind: 'image', mimeType: 'image/webp', endings: ['webp'] },
  { kind: 'pdf', mimeType: 'application/pdf', endings: ['pdf'] },
  { kind: 'word', mimeType: 'application/msword', endings: ['doc'] },
  {
    kind: 'word',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    endings: ['docx'],
  },
  { kind: 'excel', mimeType: 'application/vnd.ms-excel', endings: ['xls'] },
  {
    kind: 'excel',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    endings: ['xlsx'],
  },
  { kind: 'powerpoint', mimeType: 'application/vnd.ms-powerpoint', endings: ['ppt'] },
  {
    kind: 'powerpoint',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    endings: ['pptx'],
  },
] as const satisfies { kind: string; mimeType: string; endings: string[] }[];

export type FileType = (typeof FILE_TYPES)[number];
export type FileKind = FileType['kind'];
export type AttachmentMimeType = FileType['mimeType'];

/** The type that the name of a file claims. `undefined` for one that no Task takes. */
export function fileTypeOfName(fileName: string): FileType | undefined {
  const ending = fileName.split('.').at(-1)?.toLowerCase() ?? '';
  return FILE_TYPES.find(({ endings }) => (endings as readonly string[]).includes(ending));
}

const mimeTypeSchema = z.enum(FILE_TYPES.map(({ mimeType }) => mimeType));

export const kindOfMimeType = (mimeType: AttachmentMimeType): FileKind =>
  // The type names only what the list holds.
  FILE_TYPES.find((type) => type.mimeType === mimeType)!.kind;

/** What the history keeps of an Attachment. */
export const attachmentValuesSchema = z.object({
  fileName: z.string().min(1),
  /** What the Worker found the file to be. */
  mimeType: mimeTypeSchema,
  sizeBytes: z.number().int().positive(),
});

export type AttachmentValues = z.infer<typeof attachmentValuesSchema>;

/** One Attachment, never with anything of Google Drive. */
export const attachmentSchema = attachmentValuesSchema.extend({
  id: z.number().int().positive(),
  /** Whether the one who asks may take it out of the Task as it is now. */
  isRemovable: z.boolean(),
});

export type Attachment = z.infer<typeof attachmentSchema>;

/** For how long a file that was taken out of a Task can come back, as Drive keeps its trash. */
export const ATTACHMENT_RESTORE_MS = 30 * 24 * 60 * 60 * 1000;

/** One Removed Attachment, for someone who may bring it back. */
export const removedAttachmentSchema = attachmentValuesSchema.extend({
  id: z.number().int().positive(),
  /** The name of the Staff who took it out. `null` when that was before the system kept it. */
  removedBy: z.string().min(1).nullable(),
  /** In UTC. */
  removedAt: z.iso.datetime(),
  /** In UTC. */
  restorableUntil: z.iso.datetime(),
});

export type RemovedAttachment = z.infer<typeof removedAttachmentSchema>;

export const attachmentResponseSchema = z.object({ attachment: attachmentSchema });

/** How long an Attachment Link opens its file. */
export const ATTACHMENT_LINK_MS = 5 * 60 * 1000;

/** Every Attachment Link starts with this. The rest is its token. */
export const ATTACHMENT_LINKS_PATH = '/api/tasks/attachment-links/';

/** A new Attachment Link: an address of this system that opens one file without a session. */
export const attachmentLinkResponseSchema = z.object({
  path: z.string().startsWith(ATTACHMENT_LINKS_PATH),
});

/** From the address of an upload, whose body is the file itself. */
export const newAttachmentQuerySchema = z.object({
  fileName: z
    .string()
    .trim()
    .min(1)
    .max(FILE_NAME_MAX_LENGTH)
    .refine((name) => !/\p{Cc}/u.test(name)),
});
