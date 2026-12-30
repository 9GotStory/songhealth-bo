import { fileTypeOfName, type AttachmentMimeType } from '@shared/schemas/attachments';

const ZIP = [0x50, 0x4b, 0x03, 0x04];
const OLD_OFFICE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ANY = undefined;

/** How the content of each type begins. The new Office types are all ZIP, and so is any other ZIP. */
const SIGNATURES: Record<AttachmentMimeType, (number | undefined)[]> = {
  'image/jpeg': [0xff, 0xd8, 0xff],
  'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  // `RIFF`, the size, `WEBP`
  'image/webp': [0x52, 0x49, 0x46, 0x46, ANY, ANY, ANY, ANY, 0x57, 0x45, 0x42, 0x50],
  // `%PDF-`
  'application/pdf': [0x25, 0x50, 0x44, 0x46, 0x2d],
  'application/msword': OLD_OFFICE,
  'application/vnd.ms-excel': OLD_OFFICE,
  'application/vnd.ms-powerpoint': OLD_OFFICE,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ZIP,
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ZIP,
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': ZIP,
};
const LONGEST_SIGNATURE = Math.max(...Object.values(SIGNATURES).map(({ length }) => length));

/** What the file is, when its content and the end of its name agree on it. */
function typeOf(fileName: string, start: Uint8Array): AttachmentMimeType | undefined {
  const mimeType = fileTypeOfName(fileName)?.mimeType;
  return mimeType &&
    SIGNATURES[mimeType].every((byte, index) => byte === ANY || byte === start[index])
    ? mimeType
    : undefined;
}

/** Reads the first bytes of a stream, and gives them back with a stream that still has all of it. */
async function lookAhead(content: ReadableStream<Uint8Array>, length: number) {
  const reader = content.getReader();
  const start: number[] = [];
  const chunks: Uint8Array[] = [];
  while (start.length < length) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    chunks.push(value);
    start.push(...value.subarray(0, length - start.length));
  }
  const whole = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const seen = chunks.shift();
      const { done, value } = seen ? { done: false, value: seen } : await reader.read();
      if (done || !value) {
        controller.close();
      } else {
        controller.enqueue(value);
      }
    },
    cancel: (reason) => reader.cancel(reason),
  });
  return { start: Uint8Array.from(start), whole };
}

/**
 * Tells what a file is from its first bytes together with its name, whatever the browser called it. No
 * `mimeType` means that no Task takes it. `whole` is all of the content, those bytes included.
 */
export async function identifyFile(fileName: string, content: ReadableStream<Uint8Array>) {
  const { start, whole } = await lookAhead(content, LONGEST_SIGNATURE);
  return { mimeType: typeOf(fileName, start), whole };
}
