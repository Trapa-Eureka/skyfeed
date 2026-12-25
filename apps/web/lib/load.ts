const DELAYS_MS = [1000, 2000, 4000, 8000, 10000];
/** A request with no answer after this long counts as failed, so that it is tried again. */
const REQUEST_TIMEOUT_MS = 15_000;

/** GET one JSON document. `missing`, when given, is the answer for "404 Not Found". */
export async function getJson(path: string, signal?: AbortSignal, missing?: unknown): Promise<unknown> {
  // One controller for both reasons to give up: AbortSignal.any is missing from browsers only a few years old.
  const request = new AbortController();
  const giveUp = () => request.abort();
  const timer = setTimeout(giveUp, REQUEST_TIMEOUT_MS);
  signal?.addEventListener("abort", giveUp);
  if (signal?.aborted) giveUp();
  try {
    const response = await fetch(path, { cache: "no-store", signal: request.signal });
    if (response.status === 404 && missing !== undefined) return missing;
    if (!response.ok) throw new Error(`${path} answered ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", giveUp);
  }
}

/** Waits for every part, so that the ones that worked are taken in, then fails if any part failed. */
export async function allParts(parts: readonly Promise<unknown>[]): Promise<void> {
  const failed = (await Promise.allSettled(parts)).find((result) => result.status === "rejected");
  if (failed) throw failed.reason;
}

/**
 * Runs `load` until it succeeds, waiting longer after each failure, at most 10 seconds. Returns a function that
 * cancels: after it, nothing is tried or reported any more, and `load` must not apply an answer once its signal
 * is aborted.
 */
export function retrying(load: (signal: AbortSignal) => Promise<void>, onError: (message: string) => void): () => void {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  const attempt = async () => {
    try {
      await load(abort.signal);
    } catch (error) {
      if (abort.signal.aborted) return;
      onError(error instanceof Error ? error.message : "the stored data could not be loaded");
      timer = setTimeout(attempt, DELAYS_MS[Math.min(failures++, DELAYS_MS.length - 1)]);
    }
  };
  void attempt();
  return () => {
    abort.abort();
    clearTimeout(timer);
  };
}
