import type { Transport, TransportRequest } from "./types.ts";

type XhrCtor = new () => XMLHttpRequest;
type FormDataCtor = new () => FormData;

function toBody(request: TransportRequest): Blob | FormData {
  const Form = (globalThis as { FormData?: FormDataCtor }).FormData; // as-ok: optional host global
  if (!request.fields || !Form) return request.body;
  const form = new Form();
  for (const [name, value] of Object.entries(request.fields)) form.append(name, value);
  form.append("file", request.body);
  return form;
}

/**
 * Default transport: `XMLHttpRequest` in browsers (the only API with upload progress), `fetch` without progress
 * elsewhere. Core never touches a DOM global directly — both are looked up on `globalThis` when first used.
 */
export const defaultTransport: Transport = (request, progress) => {
  const Xhr = (globalThis as { XMLHttpRequest?: XhrCtor }).XMLHttpRequest; // as-ok: optional host global
  if (!Xhr) {
    return globalThis
      .fetch(request.url, {
        method: request.method,
        headers: { ...request.headers },
        body: toBody(request),
        signal: request.signal,
      })
      .then((r) => {
        progress(request.body.size, request.body.size);
        return { status: r.status };
      });
  }
  return new Promise((resolve, reject) => {
    const xhr = new Xhr();
    xhr.open(request.method, request.url);
    for (const [name, value] of Object.entries(request.headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) progress(e.loaded, e.total);
    };
    xhr.onload = () => resolve({ status: xhr.status });
    xhr.onerror = () => reject(new Error("network"));
    xhr.ontimeout = () => reject(new Error("timeout"));
    const abort = (): void => xhr.abort();
    xhr.onabort = () => reject(new DOMException("aborted", "AbortError"));
    if (request.signal.aborted) return abort();
    request.signal.addEventListener("abort", abort, { once: true });
    xhr.send(toBody(request));
  });
};
