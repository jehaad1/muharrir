# Muharrir in the Pages Router (Next.js)

Three files: the stylesheet in `pages/_app.tsx`, an editor in `pages/index.tsx`, and a finished page without an editor in `pages/published.tsx`. Nothing needs `"use client"`.

```bash
npm install                                          # at the repo root
npm run build                                        # build the workspace packages once
npm run dev -w @muharrir/example-nextjs-pages        # http://localhost:3002
```

`tests/next/pages-router.spec.ts` builds it, serves it and types in it.
