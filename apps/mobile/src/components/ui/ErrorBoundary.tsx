import React from 'react';
import { reportError as reportCrash, track } from '@/lib/analytics/analytics';

interface Props {
  /**
   * What to show after a crash: a node, or a function given the error, a `reset` that tries the children
   * again, and the debug report's id when `onError` made one.
   */
  fallback: React.ReactNode | ((args: { error: Error; reset: () => void; reportId: string | null }) => React.ReactNode);
  /** Called once per crash; return a debug report id (`reportError`) to hand to the fallback. */
  onError?: (error: Error, errorInfo: React.ErrorInfo) => string | null | void;
  children: React.ReactNode;
}

interface State {
  error: Error | null;
  reportId: string | null;
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { error: null, reportId: null };
  }

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('ErrorBoundary caught:', error, errorInfo);
    // Crashlytics and the usage event first, then the debug report (#130) from the caller's onError.
    try {
      reportCrash(error, 'error_boundary');
      track('error_screen_shown', { kind: 'error_boundary' });
    } catch {
      // Reporting must never be what breaks the crash screen.
    }
    try {
      const reportId = this.props.onError?.(error, errorInfo) ?? null;
      if (reportId) this.setState({ reportId });
    } catch {
      // Reporting must never be what breaks the crash screen.
    }
  }

  reset = () => {
    this.setState({ error: null, reportId: null });
  };

  render() {
    const { error, reportId } = this.state;
    if (error) {
      const { fallback } = this.props;
      return typeof fallback === 'function' ? fallback({ error, reset: this.reset, reportId }) : fallback;
    }
    return this.props.children;
  }
}
