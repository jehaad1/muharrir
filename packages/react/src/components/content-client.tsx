import { useContext } from "react";
import { useCatalogue } from "../context/catalogue.ts";
import { EditorContext } from "../context/editor-context.tsx";
import { Content, type ContentProps } from "./content.tsx";

/**
 * `<Content>` for client components inside an editor tree: renders with the features of the surrounding editor (or of
 * the provided catalogue), so nested previews, thread bodies and lazy rows match the editor they belong to.
 */
export function ContentClient(props: ContentProps): React.JSX.Element {
  const provided = useCatalogue();
  const ctx = useContext(EditorContext);
  const editor = ctx?.editor;
  const catalogue = props.catalogue ?? provided ?? editor?.catalogue;
  return (
    <Content
      {...(ctx ? { theme: ctx.theme } : {})}
      {...props}
      {...(catalogue ? { catalogue } : {})}
    />
  );
}
