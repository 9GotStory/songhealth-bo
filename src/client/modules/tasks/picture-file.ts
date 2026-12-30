import {
  ATTACHMENT_MAX_BYTES,
  FILE_TYPES,
  fileTypeOfName,
  type FileKind,
} from '@shared/schemas/attachments';
import { shrinkPicture } from '@/lib/shrink-picture';

type UnsendableCode =
  'PAYLOAD_TOO_LARGE' | 'HEIC_NOT_READABLE' | 'PICTURE_NOT_READABLE' | 'SHRINKING_FAILED';

/** A chosen file did not become one that can be sent, so nothing was sent. */
export class UnsendableFileError extends Error {
  constructor(
    readonly code: UnsendableCode,
    options?: ErrorOptions,
  ) {
    super(`The file cannot be sent: ${code}`, options);
    this.name = 'UnsendableFileError';
  }
}

/** The photos of an iPhone. No Task takes them, so they are sent as JPEG. */
const HEIC_ENDINGS = ['heic', 'heif'];
const HEIC_NAME = new RegExp(`\\.(${HEIC_ENDINGS.join('|')})$`, 'i');

/** What the file chooser offers. */
export const ACCEPTED = [...FILE_TYPES.flatMap(({ endings }) => [...endings]), ...HEIC_ENDINGS]
  .map((ending) => `.${ending}`)
  .join();

/** What a chosen file is by its name. `undefined` for one that cannot be attached. */
export const kindOfChosen = (name: string): FileKind | undefined =>
  HEIC_NAME.test(name) ? 'image' : fileTypeOfName(name)?.kind;

export const isTooLarge = ({ size }: Blob) => size > ATTACHMENT_MAX_BYTES;

const asJpegName = (name: string) =>
  fileTypeOfName(name)?.mimeType === 'image/jpeg' ? name : name.replace(/\.[^.]*$/, '.jpg');

/** Never answers with the original of a picture that should be smaller (ADR 0007). */
async function withShrunkPicture(file: File): Promise<File> {
  const isHeic = HEIC_NAME.test(file.name);
  let picture: Blob | undefined;
  try {
    picture = await shrinkPicture(file, { alwaysJpeg: isHeic });
  } catch (cause) {
    throw new UnsendableFileError('SHRINKING_FAILED', { cause });
  }
  if (!picture) {
    throw new UnsendableFileError(isHeic ? 'HEIC_NOT_READABLE' : 'PICTURE_NOT_READABLE');
  }
  return picture === file
    ? file
    : new File([picture], asJpegName(file.name), { type: picture.type });
}

/** The file to send for one that was chosen: a large picture is made smaller first. */
export async function readyToSend(file: File): Promise<File> {
  const ready = kindOfChosen(file.name) === 'image' ? await withShrunkPicture(file) : file;
  if (isTooLarge(ready)) {
    throw new UnsendableFileError('PAYLOAD_TOO_LARGE');
  }
  return ready;
}
