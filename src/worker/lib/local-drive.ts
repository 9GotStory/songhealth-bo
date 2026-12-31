import type { Drive } from './drive';
import { DriveUnavailable } from './drive-unavailable';

/** The content of the files that `scripts/seed.sql` names: a green picture, and a PDF with one empty page. */
const SAMPLES = {
  'sample-picture':
    'iVBORw0KGgoAAAANSUhEUgAAAUAAAADwCAIAAAD+Tyo8AAACD0lEQVR42u3TQQkAAAgEwUtkFgvZ3Q7+hIFJsLCpaeCpSAAGBgwMGBgMDBgYMDBgYDAwYGDAwGBgwMCAgQEDg4EBAwMGBgwMBgYMDBgYDAwYGDAwYGAwMGBgwMCAgcHAgIEBA4OBAQMDBgYMDAYGDAwYGAysAhgYMDBgYDAwYGDAwICBwcCAgQEDg4EBAwMGBgwMBgYMDBgYMDAYGDAwYGAwMGBgwMCAgcHAgIEBAwMGBgMDBgYMDAYGDAwYGDAwGBgwMGBgMDBgYMDAgIHBwICBAQMDBgYDAwYGDAwGBgwMGBgwMBgYMDBgYMDAYGDAwICBwcCAgQEDAwYGAwMGBgwMGBgMDBgYMDAYGDAwYGDAwGBgwMCAgcHAgIEBAwMGBgMDBgYMDBgYDAwYGDAwGBgwMGBgwMBgYMDAgIEBA4OBAQMDBgYDAwYGDAwYGAwMGBgwMBhYBTAwYGDAwGBgwMCAgQEDg4EBAwMGBgMDBgYMDBgYDAwYGDAwYGAwMGBgwMBgYMDAgIEBA4OBAQMDBgYMDAYGDAwYGAwMGBgwMGBgMDBgYMDAYGDAwICBAQODgQEDAwYGDAwGBgwMGBgMDBgYMDBgYDAwYGDAwICBwcCAgQEDg4EBAwMGBgwMBgYMDBgYMDAYGDAwYGAwMGBgwMCAgcHAgIEBA4OBAQMDBgYMDAYGDAwYGDAwGBgwMHC3DzY1OxVJ8aIAAAAASUVORK5CYII=',
  'sample-document':
    'JVBERi0xLjQKMSAwIG9iajw8L1R5cGUvQ2F0YWxvZy9QYWdlcyAyIDAgUj4+IGVuZG9iagoyIDAgb2JqPDwvVHlwZS9QYWdlcy9LaWRzWzMgMCBSXS9Db3VudCAxPj4gZW5kb2JqCjMgMCBvYmo8PC9UeXBlL1BhZ2UvUGFyZW50IDIgMCBSL01lZGlhQm94WzAgMCA1OTUgODQyXT4+IGVuZG9iagp4cmVmCjAgNAowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMDkgMDAwMDAgbiAKMDAwMDAwMDA1MyAwMDAwMCBuIAowMDAwMDAwMTAzIDAwMDAwIG4gCnRyYWlsZXI8PC9TaXplIDQvUm9vdCAxIDAgUj4+CnN0YXJ0eHJlZgoxNjcKJSVFT0YK',
};

const files = new Map<string, Uint8Array<ArrayBuffer>>(
  Object.entries(SAMPLES).map(([id, content]) => [
    id,
    Uint8Array.from(atob(content), (char) => char.charCodeAt(0)),
  ]),
);

const trash = new Set<string>();

/** Stands in for Google Drive on a developer's machine. It forgets every other file when the server stops. */
export const localDrive: Drive = {
  newFileId: () => Promise.resolve(`local-${crypto.randomUUID()}`),
  async upload({ id, sizeBytes, content }) {
    const received = await new Response(content).arrayBuffer();
    if (received.byteLength !== sizeBytes) {
      throw new DriveUnavailable(`Expected ${sizeBytes} bytes and got ${received.byteLength}`);
    }
    files.set(id, new Uint8Array(received));
  },
  open: (id) => Promise.resolve(trash.has(id) ? null : new Response(files.get(id)).body),
  trash(id) {
    if (files.has(id)) {
      trash.add(id);
    }
    return Promise.resolve(files.has(id));
  },
  untrash(id) {
    trash.delete(id);
    return Promise.resolve(files.has(id));
  },
};
