import type { Metadata } from "@shadow-js/dusk";
import { Missing } from "../components/missing.tsx";

export const metadata: Metadata = { title: "Page not found", robots: "noindex" };

/** Exported once as `404.html`; the host sends it for every address that has no page. */
export default Missing;
