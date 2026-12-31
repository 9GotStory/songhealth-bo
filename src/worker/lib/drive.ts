import { googleDrive } from './google-drive';
import { localDrive } from './local-drive';

export interface NewDriveFile {
  /** From `newFileId`. */
  id: string;
  name: string;
  /** The folders that lead to it, from the top. Those that are missing are added. */
  folders: string[];
  mimeType: string;
  /** Exactly as many bytes as the content has. A different number fails the upload. */
  sizeBytes: number;
  content: ReadableStream<Uint8Array>;
}

/**
 * Where the files of Attachments are. Every method throws `DriveUnavailable` when the store does not
 * answer or refuses, and nobody using the system can do anything about it.
 */
export interface Drive {
  /** The id that the next new file will have, so that it can be written down before the file is sent. */
  newFileId(): Promise<string>;
  /** Passes the file on as it comes in. */
  upload(file: NewDriveFile): Promise<void>;
  /** `null` when there is no such file, or it is in the trash. */
  open(id: string): Promise<ReadableStream | null>;
  /** Moves a file to the trash. Returns `false` when there is no such file. Nothing deletes one for good. */
  trash(id: string): Promise<boolean>;
  /**
   * Takes a file out of the trash, which one that is not there also counts as. Returns `false` when there
   * is no such file.
   */
  untrash(id: string): Promise<boolean>;
}

/** The only way to a file. A developer's machine keeps files in memory, and nowhere else does. */
export const driveFor = (env: Cloudflare.Env): Drive =>
  env.APP_ENV === 'local' ? localDrive : googleDrive(env);
