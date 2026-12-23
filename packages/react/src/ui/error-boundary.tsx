import { Component, type ErrorInfo, type ReactNode } from "react";

/** Props of {@link EditorErrorBoundary}. */
export interface EditorErrorBoundaryProps {
  readonly children: ReactNode;
  /** Text for the heading and the retry button (the boundary sits outside the editor, so it cannot translate). */
  readonly labels?: { readonly title: string; readonly retry: string };
  /** Called once per failure (report to your logger; never include document content). */
  readonly onError?: (error: Error, info: ErrorInfo) => void;
}

interface State {
  readonly error: Error | null;
}

/**
 * Keeps a rendering failure inside the editor from blanking the host page: shows a small message with "Try again"
 * (which re-mounts the children). Engine-level failures are handled separately by read-only safe mode.
 * @example
 * ```tsx
 * import { Editor, EditorErrorBoundary } from "@muharrir/react";
 *
 * export const Safe = () => (
 *   <EditorErrorBoundary>
 *     <Editor preset="blocks" />
 *   </EditorErrorBoundary>
 * );
 * ```
 */
export class EditorErrorBoundary extends Component<EditorErrorBoundaryProps, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    this.props.onError?.(error, info);
  }

  override render(): ReactNode {
    if (!this.state.error) return this.props.children;
    const labels = this.props.labels ?? { title: "The editor hit a problem", retry: "Try again" };
    return (
      <div role="alert" className="muharrir-banner" data-kind="error">
        <strong>{labels.title}</strong>
        <button
          type="button"
          className="muharrir-button"
          onClick={() => this.setState({ error: null })}
        >
          {labels.retry}
        </button>
      </div>
    );
  }
}
