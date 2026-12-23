/** The bytes of a `Blob` (`arrayBuffer()` where it exists, a `FileReader` in older environments such as jsdom). */
export function readBytes(blob: {
  arrayBuffer?: () => Promise<ArrayBuffer>;
}): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === "function") return blob.arrayBuffer();
  const Reader = (globalThis as { FileReader?: new () => FileReader }).FileReader; // as-ok: optional host global
  if (!Reader) return Promise.reject(new Error("cannot read file bytes in this environment"));
  return new Promise((resolve, reject) => {
    const reader = new Reader();
    reader.onload = () => resolve(reader.result as ArrayBuffer); // as-ok: readAsArrayBuffer result
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsArrayBuffer(blob as Blob); // as-ok: the slice is a Blob
  });
}
