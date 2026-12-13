/**
 * A crash or error report is data too. Messages can carry ids, file paths or rendered text, so what we
 * send is a fixed label as the message and the original stack frames (function names and bundle
 * positions: where it broke, not what the data was). Pure (no React Native imports) so it is unit-tested.
 */

/** The only messages a report may carry. */
export const ERROR_LABELS = [
  'error_boundary',
  'error_fallback',
  'js_fatal',
  'js_error',
  'unhandled_rejection',
  'thrown_non_error',
] as const;
export type ErrorLabel = (typeof ERROR_LABELS)[number];

// A stack frame line: Hermes/V8 "    at fn (file:1:2)", or JSC "fn@file:1:2".
const FRAME_LINE = /^\s*at\s|^\s*[^\s@]*@\S*:\d+:\d+/;

/**
 * The frame lines of a stack, without the header: the header is "Name: message" and may run over
 * several lines when the message has line breaks, so everything before the first frame is dropped.
 */
export function stackFramesOnly(stack: string | undefined | null): string {
  if (!stack) return '';
  const lines = stack.split('\n');
  const first = lines.findIndex((line) => FRAME_LINE.test(line));
  return first === -1 ? '' : lines.slice(first).join('\n');
}

/**
 * A new Error whose message is `label` and whose stack is the original's frames. The original error is
 * not kept (no `cause`, no extra fields).
 */
export function scrubbedError(error: unknown, label: ErrorLabel): Error {
  const scrubbed = new Error(label);
  const original = error instanceof Error ? error.stack : undefined;
  const frames = stackFramesOnly(original);
  scrubbed.name = 'Error';
  scrubbed.stack = frames ? `Error: ${label}\n${frames}` : `Error: ${label}`;
  return scrubbed;
}
