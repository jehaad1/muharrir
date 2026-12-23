# Uploads to R2

The browser asks your server to sign an upload, then sends the file straight to Cloudflare R2. Your storage keys stay on the server. The same code works for S3.

<!-- host:
declare const getToken: () => Promise<string>;
declare const userId: string;
-->

## The editor

```tsx
import { createEndpointUploader } from "@muharrir/core";
import { Editor } from "@muharrir/react";

const uploader = createEndpointUploader({
  endpoint: "/api/uploads/sign",
  headers: async () => ({ authorization: `Bearer ${await getToken()}` }), // your own token
  limits: { image: { maxBytes: 10 * 1024 * 1024 } },                       // optional
});

<Editor preset="blocks" uploader={uploader} />
```

## The route on your server

```ts
// app/api/uploads/sign/route.ts
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const env = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
};

const s3 = new S3Client({
  region: "auto",
  endpoint: `https://${env("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId: env("R2_KEY"), secretAccessKey: env("R2_SECRET") },
});

export async function POST(req: Request) {
  // First check who is asking, and whether they may upload here.
  const meta = (await req.json()) as { key: string; mime: string; size: number; kind: string };
  // The limits in the browser help people. These protect you.
  if (meta.size > 100 * 1024 * 1024) return new Response("too large", { status: 413 });
  if (!/^[\w-]+(\.[\w-]+)*$/.test(meta.key)) return new Response("bad name", { status: 400 });
  const key = `uploads/${userId}/${meta.key}`; // check it: it comes from the browser
  const url = await getSignedUrl(
    s3,
    new PutObjectCommand({ Bucket: env("R2_BUCKET"), Key: key, ContentType: meta.mime, ContentLength: meta.size }),
    { expiresIn: 300 },
  );
  return Response.json({
    url,
    method: "PUT",
    headers: { "content-type": meta.mime },
    publicUrl: `${env("R2_PUBLIC_BASE")}/${key}`, // the public address of the bucket
  });
}
```

The signature is good for five minutes and for one file of this size and type. Check `meta.mime` against a list of types you accept.

## Let the browser send files to the bucket

Add this CORS rule to the bucket, with the address of your app:

```json
[{ "AllowedOrigins": ["https://your.app"], "AllowedMethods": ["PUT"], "AllowedHeaders": ["content-type"], "MaxAgeSeconds": 3600 }]
```

## What the editor does

- It reads the first bytes of a file to find its real type, and refuses programs.
- The name people see stays as it was, in any language. `meta.key` is a safe version of it for storage.
- If the signature has expired, it asks for a new one once. Any other failure leaves a placeholder with a button to try again.
- It accepts only `https:` addresses from your route. For a local test server, pass `allowInsecure: true`.

## Private files

If the bucket is private, write an uploader with `resolveUrl`, which returns a signed address each time a file is shown. See [Media, uploads and embeds](../guide/media.md).

## Files nobody uses

A file stays in the bucket when someone removes it from the document or stops the upload. Clean up on your side, for example with a rule that deletes files no document points to.

This recipe is tested against a stand-in for the storage. It has not been run against a live bucket.
