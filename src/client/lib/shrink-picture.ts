export interface ShrinkOptions {
  /** Makes a JPEG of a picture that is small enough too. */
  alwaysJpeg: boolean;
}

/** What the background script answers. */
export type ShrinkAnswer = { picture: Blob } | 'small enough' | 'unreadable' | 'failed';

/** Far longer than any phone needs. Without an end, a script that died would hold up the next files. */
const LONGEST_WAIT_MS = 60_000;

/**
 * Makes a picture small enough to send, away from the page so that nothing freezes. The answer is a
 * JPEG, or the same picture when there was no need. `undefined` means that this browser cannot read it.
 * Fails when shrinking did not work this time.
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
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const answer = await new Promise<ShrinkAnswer>((resolve, reject) => {
      background.onmessage = ({ data }: MessageEvent<ShrinkAnswer>) => resolve(data);
      background.onerror = () => reject(new Error('The script that shrinks pictures did not run'));
      timer = setTimeout(() => reject(new Error('Shrinking took too long')), LONGEST_WAIT_MS);
      background.postMessage({ picture, ...options });
    });
    if (answer === 'failed') {
      throw new Error('The picture could not be shrunk');
    }
    if (answer === 'unreadable') {
      return undefined;
    }
    return answer === 'small enough' ? picture : answer.picture;
  } finally {
    clearTimeout(timer);
    background.terminate();
  }
}
