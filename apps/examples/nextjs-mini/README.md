# Muharrir · mini editor (Next.js)

The smallest useful integration: a Server Component page plus one client component (`app/mini-editor.tsx`).

```bash
npm install            # at the repo root
npm run build          # build the workspace packages once (turbo)
npm run dev:mini       # http://localhost:3001
```

What it shows: `<Editor preset="mini" />` (inline marks + selection toolbar, no blocks), a controlled initial document, and
the live Markdown export from `onChange` (`change.getMarkdown()` is lazy: it only runs because this page asks for it).
