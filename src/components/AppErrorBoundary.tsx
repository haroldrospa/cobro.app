import React from 'react';

interface State {
  hasError: boolean;
  isRecovering: boolean;
  retryCount: number;
}

function isDomReconciliationError(error: Error | null | undefined): boolean {
  const msg = error?.message || '';
  return (
    msg.includes('removeChild') ||
    msg.includes('insertBefore') ||
    msg.includes('not a child of this node')
  );
}

/**
 * Global Error Boundary — catches React 18 concurrent mode DOM reconciliation
 * errors (e.g. "removeChild: node is not a child of this node") caused by
 * third-party libraries (embla-carousel, driver.js, Radix UI portals) that
 * directly mutate the DOM outside of React's fiber tree.
 *
 * On DOM reconciliation errors it auto-recovers up to 3 times.
 * On any other error (or after 3 retries) it shows a minimal fallback UI
 * immediately instead of remounting children in an infinite loop.
 */
export class AppErrorBoundary extends React.Component<
  React.PropsWithChildren,
  State
> {
  constructor(props: React.PropsWithChildren) {
    super(props);
    this.state = { hasError: false, isRecovering: false, retryCount: 0 };
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return {
      hasError: true,
      isRecovering: isDomReconciliationError(error),
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    if (isDomReconciliationError(error) && this.state.retryCount < 3) {
      // Auto-recover: reset error state after a tick to allow React to re-render
      setTimeout(() => {
        this.setState(prev => ({
          hasError: false,
          isRecovering: false,
          retryCount: prev.retryCount + 1,
        }));
      }, 0);
    } else {
      console.error('[AppErrorBoundary] Unrecoverable error:', error, info);
      if (this.state.isRecovering) {
        this.setState({ isRecovering: false });
      }
    }
  }

  render() {
    if (this.state.hasError) {
      if (this.state.isRecovering && this.state.retryCount < 3) {
        return null;
      }

      return (
        <div className="flex min-h-screen items-center justify-center bg-background p-8 text-center">
          <div className="space-y-4">
            <h1 className="text-2xl font-black">Algo salió mal</h1>
            <p className="text-muted-foreground">
              Ocurrió un error inesperado. Por favor recarga la página.
            </p>
            <button
              onClick={() => window.location.reload()}
              className="px-6 py-2 bg-emerald-500 text-white rounded-xl font-bold hover:bg-emerald-400 transition-colors"
            >
              Recargar página
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
