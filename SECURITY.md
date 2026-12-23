# Security

## Report a problem

Report it in private: open the **Security** tab of this repository and choose **Report a vulnerability**. Please do not open a public issue.

Helpful in a report: the package and version, a small document or code sample, what happens, and what an attacker gains.

Fixes go into the newest version.

## What the code does

- **Content is checked by the schema.** HTML, Markdown, JSON, DOCX and pasted content pass the same checks. Nothing is inserted as markup.
- **No text becomes code or markup.** A check refuses `innerHTML`, `insertAdjacentHTML`, `document.write`, `srcdoc`, `eval` and similar in library code, unless the line says why it is safe.
- **Addresses have an allow-list.** `http`, `https`, `mailto`, `tel` and relative links, everywhere, also in exports.
- **Files are judged by their bytes.** Programs are refused, and so is an SVG with scripts.
- **Keys stay on your server.** `openRouter()` refuses to talk to OpenRouter from the browser. Uploads use signed addresses.
- **No telemetry.** The library calls only the adapters that you set up. Logs and events hold no document content by default.
- **Readers have limits.** ZIP, DOCX, XLSX, CSV and HTML are bounded in size and depth. Search patterns run on a linear-time engine by default.
- **Dependencies are checked** for license and number, and `npm audit` runs in CI.

More in the [threat model](docs/internals/threat-model.md), and in the [recipe for a strict content policy](docs/recipes/csp.md).

## What to know

- No independent expert has reviewed the security.
- Convex, R2 and OpenRouter were tested with fakes and models, not with live accounts.
- The DOCX and XLSX readers were tested with generated and damaged files, not with a large collection of real ones.
- A locked block is a help for writers, not access control. Check permissions on your server.
- Tables use inline `style` attributes. A strict `style-src-attr` needs an exception.
- GitHub Actions are pinned by major version, not by commit.
