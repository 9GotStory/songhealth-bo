import { kindOfMimeType, type AttachmentMimeType } from '@shared/schemas/attachments';

/** Anything but a picture is only ever downloaded. */
const isShownInPage = (mimeType: AttachmentMimeType) => kindOfMimeType(mimeType) === 'image';

/** What `encodeURIComponent` leaves alone and the header does not allow (RFC 8187). */
const encodeFileName = (name: string) =>
  encodeURIComponent(name).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/** The headers that a file which people attached goes to the browser with. */
export const fileHeaders = ({
  fileName,
  mimeType,
}: {
  fileName: string;
  mimeType: AttachmentMimeType;
}) => ({
  'content-type': mimeType,
  'content-disposition': `${isShownInPage(mimeType) ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeFileName(fileName)}`,
  // For whoever asked, and no longer than they look at it.
  'cache-control': 'private, no-store',
  'content-security-policy': "default-src 'none'; sandbox",
});
