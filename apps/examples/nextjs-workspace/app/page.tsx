import { Workspace } from "../components/workspace";

/** Server Component shell; the whole workspace is a client component (editor state lives in the browser). */
export default function Page(): React.JSX.Element {
  return <Workspace />;
}
