import type { ContentProps } from "./content.tsx";
import { ContentClient } from "./content-client.tsx";

/**
 * A document standing where its editor will be: the live editor's own wrappers around static content, so opening the
 * editor does not move a pixel.
 */
export function StaticBody({
  width,
  ...content
}: ContentProps & { readonly width?: "full" }): React.JSX.Element {
  return (
    <div
      className="muharrir-editor"
      data-preset={content.preset}
      data-frame="none"
      {...(width ? { "data-width": width } : {})}
    >
      <div className="muharrir-editor-body">
        <ContentClient {...content} />
      </div>
    </div>
  );
}
