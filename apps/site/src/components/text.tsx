/** A text in both languages. The style sheet shows the one of the page, so a switch takes one frame and never flashes. */
export function T(props: { readonly en: string; readonly ar: string }) {
  return (
    <>
      <span class="in-en">{props.en}</span>
      <span class="in-ar" lang="ar">
        {props.ar}
      </span>
    </>
  );
}
