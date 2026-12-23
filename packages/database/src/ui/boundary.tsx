import { Component, type ErrorInfo, type ReactNode } from "react";

/** Props of {@link ViewBoundary}. */
export interface ViewBoundaryProps {
  readonly children: ReactNode;
  readonly message: string;
  readonly retryLabel: string;
  /** Changing this resets the boundary (e.g. the active view id). */
  readonly resetKey: string;
}

interface State {
  readonly failed: boolean;
}

/** Keeps a crashing view from taking the whole page down: shows a message and a retry button (docs/internals/database.md §7). */
export class ViewBoundary extends Component<ViewBoundaryProps, State> {
  override state: State = { failed: false };
  static getDerivedStateFromError(): State {
    return { failed: true };
  }
  override componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Content is never logged (AGENTS.md rule 12); the boundary only contains the failure.
  }
  override componentDidUpdate(prev: ViewBoundaryProps): void {
    if (prev.resetKey !== this.props.resetKey && this.state.failed)
      this.setState({ failed: false });
  }
  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="muharrir-db-empty" role="alert">
        <p>{this.props.message}</p>
        <button
          type="button"
          className="muharrir-btn"
          onClick={() => this.setState({ failed: false })}
        >
          {this.props.retryLabel}
        </button>
      </div>
    );
  }
}
