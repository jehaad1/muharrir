# Media, uploads and embeds

People can add images, video, audio and files, and show pages from other sites. You decide where files go and which sites are allowed.

<!-- demo: media -->

## Uploads

Files need a place to go. Give the editor an uploader. Your server signs a request, and the browser sends the file straight to storage:

```tsx
import { createEndpointUploader } from "@muharrir/core";
import { Editor } from "@muharrir/react";

const uploader = createEndpointUploader({ endpoint: "/api/uploads" });

export const Page = () => <Editor preset="blocks" uploader={uploader} />;
```

People can then paste, drop or pick files. Each one shows its progress, and a failed upload can be tried again. Without an uploader, files are refused and a link still works.

Your endpoint receives the name, type, size and a safe `key` for the file. It answers with `url`, where the browser sends the file, and `publicUrl`, which goes into the document. [Uploads to R2](../recipes/uploads-r2.md) has the server side.

### Size and type

```tsx
import { createEndpointUploader } from "@muharrir/core";

export const uploader = createEndpointUploader({
  endpoint: "/api/uploads",
  limits: { image: { maxBytes: 5_000_000, accept: ["image/png", "image/jpeg"] } },
});
```

Without limits an image may have 25 MB, a video 500 MB, and audio and other files 100 MB. The editor reads the bytes of a file to find its type and does not trust the name. Your server should check again.

### Your own transport and private files

An uploader is an object, so you can write your own. `sign` is the only function it needs. `upload` replaces the way the file is sent, and `resolveUrl` gives a fresh address for a private file each time it is shown:

<!-- host:
import type { SignedUpload, UploadMeta } from "@muharrir/core";
declare const api: { sign(meta: UploadMeta): Promise<SignedUpload>; signedGet(src: string): Promise<{ url: string; expiresAt: number }> };
-->
```ts
import type { Uploader } from "@muharrir/core";

export const uploader: Uploader = {
  sign: (meta) => api.sign(meta),
  resolveUrl: (src) => api.signedGet(src),
};
```

The document keeps the stable address, and never the one that expires.

## Images

Drag an edge to resize. The toolbar has alignment, alternative text and a caption. To ask for alternative text:

```tsx
import { Editor } from "@muharrir/react";

<Editor preset="blocks" features={{ image: { requireAlt: true } }} />;
```

## Embeds

Paste a link from YouTube, Vimeo, Loom and others, and choose Embed. To load nothing from the other site until someone presses play:

```tsx
import { Editor } from "@muharrir/react";

<Editor preset="blocks" features={{ embed: { clickToLoad: true, allowHosts: ["maps.example.com"] } }} />;
```

Only known sites and the hosts you allow can be framed.

## Bookmarks

A bookmark shows the title and picture of a page. A browser cannot read other sites, so your server does it:

```tsx
import type { BookmarkResolver } from "@muharrir/core";
import { Editor } from "@muharrir/react";

const resolve: BookmarkResolver = async (url, { signal }) => {
  const res = await fetch("/api/bookmark", { method: "POST", body: JSON.stringify({ url }), signal });
  return res.ok ? await res.json() : null;
};

export const Page = () => <Editor preset="blocks" bookmarkResolver={resolve} />;
```

Return `title`, `description`, `image`, `favicon` and `siteName`, or as many as you have. With `null` the card shows the address.

On the server, check the address with `isPublicFetchUrl` first, so that nobody can make it read a private machine. See [Security](security.md).

## Uploads and saving

A file that is still on its way has a placeholder in the document. The browser asks before the page closes while uploads are running. To let them continue after a reload, see [Saving and recovery](saving.md).
