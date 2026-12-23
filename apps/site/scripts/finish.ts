import { copyFileSync, readFileSync, renameSync, rmdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** After the export: the page for missing addresses, the site map and robots, with the address the site is served from. */
const origin = (process.env["SITE_URL"] ?? "http://localhost:5400").replace(/\/$/, "");
const site = join(import.meta.dirname, "..");
const out = join(site, "dist/static");
const all = JSON.parse(readFileSync(join(site, "src/generated/paths.json"), "utf8")) as string[];
const paths = all.filter((p) => p !== "/404/" && p !== "/docs/");
renameSync(join(out, "404/index.html"), join(out, "404.html"));
rmdirSync(join(out, "404"));
writeFileSync(
  join(out, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map((p) => `<url><loc>${origin}${p}</loc></url>`).join("")}</urlset>\n`,
);
writeFileSync(join(out, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`);
// The settings of the host travel with the files: `vercel deploy --prod dist/static`.
copyFileSync(join(site, "vercel.json"), join(out, "vercel.json"));
