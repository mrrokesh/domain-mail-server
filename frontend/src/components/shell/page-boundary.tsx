import { Component, Suspense, type ErrorInfo, type ReactNode } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { SkeletonLines } from '../ui/skeleton';

type BoundaryProps = { children: ReactNode; resetKey: string };
type BoundaryState = { error: Error | null };

class ErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  override state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Page render failed', error, info.componentStack);
  }

  override componentDidUpdate(prev: BoundaryProps) {
    // Navigating to another page clears a previous crash.
    if (this.state.error && prev.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="page-wrap stack" role="alert">
        <h1 className="h2">Something went wrong</h1>
        <p>This page failed to load. Your data is safe. Try again, or reload the page.</p>
        <div className="row">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => window.location.reload()}
          >
            Reload page
          </button>
          <button type="button" className="btn" onClick={() => this.setState({ error: null })}>
            Try again
          </button>
        </div>
      </div>
    );
  }
}

/**
 * Outlet wrapper: lazy route chunks suspend here, and render crashes are contained here.
 * `reserve` is the height held while a page loads, so content below it (the footer) does not jump.
 */
export function PageBoundary({ reserve = '100vh' }: { reserve?: string }) {
  const { pathname } = useLocation();
  return (
    <ErrorBoundary resetKey={pathname}>
      <Suspense
        fallback={
          <div
            className="page-wrap"
            style={{ minHeight: reserve }}
            role="status"
            aria-live="polite"
            aria-label="Loading page"
          >
            <SkeletonLines count={5} />
          </div>
        }
      >
        <Outlet />
      </Suspense>
    </ErrorBoundary>
  );
}
