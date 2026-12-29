/** Some browsers refuse storage altogether. Then what a page wanted to remember is lost. */
export function attempt<T>(action: () => T): T | undefined {
  try {
    return action();
  } catch {
    return undefined;
  }
}
