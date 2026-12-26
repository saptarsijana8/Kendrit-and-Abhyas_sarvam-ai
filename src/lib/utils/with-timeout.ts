/**
 * Small timeout wrapper for a single awaitable step.
 *
 * The app talks to Supabase Auth and PostgREST over the network. If one of
 * those calls never answers, a page would stay in its loading state forever.
 * Every call that can stall is wrapped here so it fails with a normal error
 * that the nearest error boundary (or the retry card) can show.
 */

export class TimeoutError extends Error {
  readonly timeoutMs: number;

  constructor(label: string, timeoutMs: number) {
    super(`${label} did not respond within ${timeoutMs} ms`);
    this.name = "TimeoutError";
    this.timeoutMs = timeoutMs;
  }
}

export function withTimeout<T>(input: PromiseLike<T>, timeoutMs: number, label: string): Promise<T> {
  const promise = Promise.resolve(input);
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(label, timeoutMs)), timeoutMs);
    // Never keep a server process alive just for this timer.
    (timer as { unref?: () => void }).unref?.();
  });

  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}
