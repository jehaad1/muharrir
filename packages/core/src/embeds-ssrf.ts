/**
 * Is this URL safe for a SERVER-side bookmark resolver to fetch (`docs/internals/edge-cases.md EC-EMB-10`)? Rejects non-HTTP(S) schemes,
 * credentials, `localhost`, private/loopback/link-local/metadata IPv4 and IPv6 literals and numeric-obfuscated hosts.
 * This is the syntactic half of SSRF protection: a resolver MUST also re-check the address after DNS resolution and on
 * every redirect hop (a hostname can resolve to a private address): see "Bookmarks and other pages your server reads"
 * in `docs/guide/security.md`.
 * @example
 * ```tsx
 * import { isPublicFetchUrl } from "@muharrir/core";
 *
 * isPublicFetchUrl("http://169.254.169.254/"); // false
 * ```
 */
export function isPublicFetchUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  if (url.username || url.password) return false;
  const host = url.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  if (
    host === "" ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  )
    return false;
  if (host.includes(":")) return isPublicIpv6(host);
  // The WHATWG parser already normalizes 0x7f.1, 2130706433, 017700000001 … to dotted decimal.
  const v4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
  if (v4) return isPublicIpv4(v4.slice(1).map(Number));
  return /\.[a-z]{2,}$/.test(host); // a bare single-label name resolves via search domains: refuse
}

function isPublicIpv4([a = 0, b = 0]: readonly number[]): boolean {
  return !(
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) || // link-local + cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224 // multicast / reserved
  );
}

function isPublicIpv6(host: string): boolean {
  if (host === "::" || host === "::1") return false;
  if (
    host.startsWith("fe8") ||
    host.startsWith("fe9") ||
    host.startsWith("fea") ||
    host.startsWith("feb")
  )
    return false; // link-local
  if (host.startsWith("fc") || host.startsWith("fd")) return false; // unique local
  const mapped = /^::ffff:(?:(\d+)\.(\d+)\.(\d+)\.(\d+)|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/.exec(
    host,
  );
  if (mapped) {
    if (mapped[1]) return isPublicIpv4([mapped[1], mapped[2], mapped[3], mapped[4]].map(Number));
    const hi = Number.parseInt(mapped[5] ?? "0", 16);
    return isPublicIpv4([hi >> 8, hi & 255]);
  }
  return true;
}
