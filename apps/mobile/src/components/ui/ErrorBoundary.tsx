import React from 'react';

interface Props {
  /** What to show after a crash: a node, or a function given the error and a `reset` that tries the children again. */
  fallback: React.ReactNode | ((args: { error: Error; reset: () => void }) => React.ReactNode);
  children: React.ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('ErrorBoundary caught:', error, errorInfo);
  }

  reset = () => {
    this.setState({ error: null });
  };

  render() {
    const { error } = this.state;
    if (error) {
      const { fallback } = this.props;
      return typeof fallback === 'function' ? fallback({ error, reset: this.reset }) : fallback;
    }
    return this.props.children;
  }
}
