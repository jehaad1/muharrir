import { onMount } from "@shadow-js/core";

/** `/docs/` opens the first guide. */
export default function DocsHome() {
  onMount(() => location.replace("/docs/start/"));
  return (
    <main id="content" class="plain">
      <a href="/docs/start/">Getting started</a>
    </main>
  );
}
