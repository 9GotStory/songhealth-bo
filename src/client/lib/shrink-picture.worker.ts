import type { ShrinkAnswer, ShrinkOptions } from './shrink-picture';

// Runs in the background of the page. Only `shrink-picture.ts` starts it.

const LONGEST_SIDE = 1920;
const JPEG_QUALITY = 0.8;

async function shrink(picture: Blob, { alwaysJpeg }: ShrinkOptions): Promise<ShrinkAnswer> {
  // Turned the way that the camera was held.
  const source = await createImageBitmap(picture).catch(() => undefined);
  if (!source) {
    return 'unreadable';
  }
  const scale = Math.min(1, LONGEST_SIDE / Math.max(source.width, source.height));
  if (scale === 1 && !alwaysJpeg) {
    return 'small enough';
  }
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.round(source.width * scale)),
    Math.max(1, Math.round(source.height * scale)),
  );
  const context = canvas.getContext('2d');
  if (!context) {
    return 'failed';
  }
  // A JPEG has no transparency, which would turn black.
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  source.close();
  return { picture: await canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY }) };
}

addEventListener('message', ({ data }: MessageEvent<ShrinkOptions & { picture: Blob }>) => {
  shrink(data.picture, data).then(
    (answer) => postMessage(answer),
    () => postMessage('failed' satisfies ShrinkAnswer),
  );
});
