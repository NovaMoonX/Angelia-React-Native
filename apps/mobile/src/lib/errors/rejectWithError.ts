/**
 * Rejects a thunk without losing the error behind it. A thunk's rejection must be a plain value, so the
 * catch used to pass only `err.message`, and the debug report lost the error's code, stack and `cause`.
 * `rejectWithError` still rejects with the message, and remembers the caught error under it
 * (`rememberRawError`) so the report for that message can find it again.
 *
 * Pure: no React Native imports, so node tests can load it.
 */
import { rememberRawError } from './errorReportStore';

/**
 * In a thunk's `catch (err)`: `return rejectWithError(err, 'Failed to edit message', rejectWithValue);`.
 * Without a fallback, a non-Error is passed through as it came: `rejectWithError(err, rejectWithValue)`.
 */
export function rejectWithError<Result>(err: unknown, rejectWithValue: (value: unknown) => Result): Result;
export function rejectWithError<Result>(
  err: unknown,
  fallback: string,
  rejectWithValue: (value: unknown) => Result,
): Result;
export function rejectWithError<Result>(
  err: unknown,
  fallbackOrReject: string | ((value: unknown) => Result),
  maybeReject?: (value: unknown) => Result,
): Result {
  const rejectWithValue = typeof fallbackOrReject === 'function' ? fallbackOrReject : maybeReject;
  if (!rejectWithValue) throw new Error('rejectWithError needs rejectWithValue');
  const fallback = typeof fallbackOrReject === 'function' ? err : fallbackOrReject;
  rememberRawError(err);
  return rejectWithValue(err instanceof Error ? err.message : fallback);
}
