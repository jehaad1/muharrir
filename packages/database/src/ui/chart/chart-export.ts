/** Serialize an SVG with every `var(--token)` resolved, so the file looks right outside the page (no CSS needed). */
export function svgToString(svg: SVGSVGElement): string {
  const clone = svg.cloneNode(true) as SVGSVGElement; // as-ok: cloning an SVG element
  const cs = svg.ownerDocument.defaultView?.getComputedStyle(svg);
  const resolve = (text: string): string =>
    text.replace(
      /var\((--[\w-]+)\)/g,
      (_m, name: string) => cs?.getPropertyValue(name).trim() || "currentColor",
    );
  for (const el of [clone, ...clone.querySelectorAll<SVGElement>("*")]) {
    const style = el.getAttribute("style");
    if (style) el.setAttribute("style", resolve(style));
  }
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("font-family", cs?.fontFamily ?? "sans-serif");
  const bg = cs?.getPropertyValue("--muharrir-bg").trim();
  if (bg) {
    // Built as a node, never parsed from a string: the color comes from the host's CSS (EC-SEC-07).
    const rect = svg.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "rect");
    rect.setAttribute("width", "100%");
    rect.setAttribute("height", "100%");
    rect.setAttribute("fill", bg);
    clone.prepend(rect);
  }
  return new XMLSerializer().serializeToString(clone);
}

/** Render an SVG to a PNG blob (2× for sharpness). `null` when the browser cannot rasterize it. */
export function svgToPng(svg: SVGSVGElement, width: number, height: number): Promise<Blob | null> {
  const doc = svg.ownerDocument;
  const url = URL.createObjectURL(
    new Blob([svgToString(svg)], { type: "image/svg+xml;charset=utf-8" }),
  );
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = doc.createElement("canvas");
      canvas.width = width * 2;
      canvas.height = height * 2;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(null);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob((b) => resolve(b), "image/png");
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

/** Download a blob as a file. */
export function downloadBlob(doc: Document, name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = doc.createElement("a");
  a.href = url;
  a.download = name;
  doc.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
