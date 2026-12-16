/**
 * Numbers the shares as they arrive, so that when two are being prepared at once only the newest one
 * is kept. Preparing takes a moment (videos are opened, photos compressed), and a short share can
 * finish after a longer one that arrived before it: without this, the older share would land last
 * and replace the newer one.
 */
export function createCaptureSequence() {
  let latest = 0;
  return {
    /** Call when a share arrives; keep the number to ask `isLatest` once its files are ready. */
    next(): number {
      latest += 1;
      return latest;
    },
    /** False when a newer share has arrived since `capture` was taken. */
    isLatest(capture: number): boolean {
      return capture === latest;
    },
  };
}
