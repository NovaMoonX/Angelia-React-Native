import { useCallback } from 'react';
import { useToast } from '@/hooks/useToast';
import { reportError, type ReportErrorInput, type ReportedError } from '@/lib/errors/reportError';

/**
 * Shows a failure as an error toast in plain, friendly words, and keeps the debug report behind it
 * (debug users get "Details" on the toast). One line at the call site:
 * `showError({ action: 'add your reaction', error: err, context: { postId, messageId } })`.
 */
export function useShowError() {
  const { addToast } = useToast();
  return useCallback(
    (input: ReportErrorInput): ReportedError => {
      const shown = reportError(input);
      addToast({
        type: 'error',
        title: shown.title,
        description: shown.message ?? undefined,
        reportId: shown.reportId,
      });
      return shown;
    },
    [addToast],
  );
}
