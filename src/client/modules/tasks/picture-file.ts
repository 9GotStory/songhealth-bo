import {
  ATTACHMENT_MAX_BYTES,
  FILE_TYPES,
  fileTypeOfName,
  type FileKind,
} from '@shared/schemas/attachments';
import { shrinkPicture } from '@/lib/shrink-picture';

/** Found out while a file was made ready, and trying again would find the same. */
export class UnsendableFile extends Error {
  constructor(readonly code: 'PAYLOAD_TOO_LARGE' | 'HEIC_NOT_READABLE') {
    super(code);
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

async function withShrunkPicture(file: File): Promise<File> {
  const isHeic = HEIC_NAME.test(file.name);
  const picture = await shrinkPicture(file, { alwaysJpeg: isHeic });
  if (!picture && isHeic) {
    throw new UnsendableFile('HEIC_NOT_READABLE');
  }
  // The Worker says what is wrong with a picture that no browser can read.
  return !picture || picture === file
    ? file
    : new File([picture], asJpegName(file.name), { type: picture.type });
}

/** The file to send for one that was chosen: a large picture is made smaller first. */
export async function readyToSend(file: File): Promise<File> {
  const ready = kindOfChosen(file.name) === 'image' ? await withShrunkPicture(file) : file;
  if (isTooLarge(ready)) {
    throw new UnsendableFile('PAYLOAD_TOO_LARGE');
  }
  return ready;
}
