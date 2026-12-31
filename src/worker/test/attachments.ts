import { env } from 'cloudflare:workers';

let added = 0;

interface NewAttachment {
  taskId: number | null;
  uploadedBy: number;
  driveFileId?: string;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
  status?: 'uploading' | 'stored';
  createdAt?: string;
  removedAt?: string;
  removedBy?: number;
  /** When Drive had it in the trash. */
  trashedAt?: string;
}

/** Adds one Attachment directly to D1, for tests that need one that no upload could leave. Returns its id. */
export async function addAttachment({
  taskId,
  uploadedBy,
  driveFileId,
  fileName = 'เอกสารทดสอบ.pdf',
  mimeType = 'application/pdf',
  sizeBytes = 1024,
  status = 'stored',
  createdAt = new Date().toISOString(),
  removedAt,
  removedBy,
  trashedAt,
}: NewAttachment): Promise<number> {
  added += 1;
  const id = await env.DB.prepare(
    `INSERT INTO task_attachments
       (task_id, drive_file_id, file_name, mime_type, size_bytes, status, uploaded_by_staff_id,
        created_at, removed_at, removed_by_staff_id, trashed_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
     RETURNING id`,
  )
    .bind(
      taskId,
      driveFileId ?? `test-drive-file-${added}`,
      fileName,
      mimeType,
      sizeBytes,
      status,
      uploadedBy,
      createdAt,
      removedAt ?? null,
      removedBy ?? null,
      trashedAt ?? null,
    )
    .first<number>('id');
  if (id === null) {
    throw new Error('Failed to add an Attachment');
  }
  return id;
}
