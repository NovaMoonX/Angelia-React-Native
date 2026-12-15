/**
 * What a reaction thunk rejects with when a toggle of the same reaction is still being written
 * (a second press of the same chip or button). Callers don't show it: the first press is already
 * doing the work.
 */
export const REACTION_IN_PROGRESS_MESSAGE = 'Reaction already in progress';

/** Whether `err` (what `unwrap()` throws) is that rejection. */
export function isReactionInProgressRejection(err: unknown): boolean {
  return err === REACTION_IN_PROGRESS_MESSAGE
    || (err instanceof Error && err.message === REACTION_IN_PROGRESS_MESSAGE);
}
