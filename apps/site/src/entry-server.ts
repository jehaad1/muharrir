import type { HandlerOptions } from "@shadow-js/dusk/server";

const origin = new URL(process.env["SITE_URL"] ?? "http://localhost:5400");

export const options = {
  trailingSlash: "always",
  security: { allowedHosts: [origin.hostname, "localhost"] },
  document: {
    lang: "en",
    head: `<script src="/boot.js"></script><link rel="preload" href="/fonts/qantara-bold-latin.woff2" as="font" type="font/woff2" crossorigin><link rel="preload" href="/fonts/mizan-regular-latin.woff2" as="font" type="font/woff2" crossorigin><link rel="icon" href="/brand/mark.svg" type="image/svg+xml"><link rel="icon" href="/favicon.png" sizes="64x64"><link rel="apple-touch-icon" href="/apple-touch-icon.png">`,
  },
} satisfies Omit<HandlerOptions, "manifest">;

export default options;
