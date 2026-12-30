export interface ShrinkOptions {
  /** Makes a JPEG of a picture that is small enough too. */
  alwaysJpeg: boolean;
}

/** What the background script answers. */
export type ShrinkAnswer = { picture: Blob } | 'small enough' | 'unreadable';

/**
 * Makes a picture small enough to send, away from the page so that nothing freezes. The answer is a
 * JPEG, or the same picture when there was no need. `undefined` means that this browser cannot read it.
 * This is the only place that knows how pictures are shrunk.
 */
export async function shrinkPicture(
  picture: Blob,
  options: ShrinkOptions,
): Promise<Blob | undefined> {
  // Its own file, which the browser loads only now.
  const background = new Worker(new URL('./shrink-picture.worker.ts', import.meta.url), {
    type: 'module',
  });
  try {
    const answer = await new Promise<ShrinkAnswer>((resolve, reject) => {
      background.onmessage = ({ data }: MessageEvent<ShrinkAnswer>) => resolve(data);
      // The script did not load. A TypeError is what `fetch` gives when there is no connection.
      background.onerror = () => reject(new TypeError('The script that shrinks pictures failed'));
      background.postMessage({ picture, ...options });
    });
    if (answer === 'unreadable') {
      return undefined;
    }
    return answer === 'small enough' ? picture : answer.picture;
  } finally {
    background.terminate();
  }
}
