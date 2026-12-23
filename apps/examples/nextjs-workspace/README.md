# Workspace example (Next.js)

A small document app on Muharrir that you can start from.

- A list of documents with autosave in local storage. Replace `lib/storage.ts` with your backend.
- An outline, and an inspector for the Markdown, HTML and JSON of the page.
- Edit, read-only and locked mode, and three presets.
- English and Arabic, light and dark.
- A published view with `<Content>`, which mounts no editor.
- Import and export of `.md`, `.html` and `.json`.

```bash
npm install && npm run build   # once, at the root of the repository
npm run dev:workspace          # http://localhost:3002
```
