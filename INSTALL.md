# Installing

Muharrir (محرّر) is not on npm yet. Today you build the packages from the repository and install the files in your app. It takes a few commands.

## What you need

- Node 22.18 or newer to build. Your app can run on Node 20.
- npm 10 or newer. The repository works with npm only. Your own app can use any package manager.
- React 18.3 or 19 in your app.

## 1. Build the packages

```sh
git clone https://github.com/jehaad1/muharrir
cd muharrir
npm ci
npm run pack:all
```

This builds every package and writes one `.tgz` file for each into the folder `.packs`.

## 2. Install them in your app

Copy the files you need into your app, for example into a folder named `vendor`, so that everyone on your team and your build server have them:

```sh
mkdir -p vendor
cp ../muharrir/.packs/muharrir-{core,react,styles}-*.tgz vendor/
npm install ./vendor/muharrir-core-*.tgz ./vendor/muharrir-react-*.tgz ./vendor/muharrir-styles-*.tgz
```

Install the packages in one command. They depend on each other, and npm would look for a missing one on the registry.

These are optional. Add their files the same way:

| Package | What it adds |
| --- | --- |
| `@muharrir/collab` | Live editing with Yjs or your own server |
| `@muharrir/ai` | The assistant and agents |
| `@muharrir/database` | Database blocks |
| `@muharrir/export` | Word, Excel and CSV |
| `@muharrir/expo` | The editor in an Expo app |
| `@muharrir/testing` | Helpers for your tests |

## 3. Try it

```tsx
"use client";
import "@muharrir/styles/muharrir.css";
import { Editor } from "@muharrir/react";

export const Notes = () => <Editor preset="blocks" />;
```

Continue with [Getting started](docs/guide/start.md).

## Update

Pull the repository, run `npm ci` and `npm run pack:all` again, and install the new files. The [changelog](https://github.com/jehaad1/muharrir/blob/main/CHANGELOG.md) says what is new. All packages share one version. Update them together.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| npm says that `@muharrir/core` was not found | Install all the files you use in one command |
| `Cannot read properties of null (reading 'edgesOut')` | npm 10 stops like this when it installs `vitest` 4. Use npm 11 |
| The editor has no styles | Import `@muharrir/styles/muharrir.css` once. See [Troubleshooting](docs/guide/troubleshooting.md) |
| Old code after an update | Delete the old files from `vendor` and install again |

To check that the packages install into a clean app, run `npm run smoke:install` in the repository. It needs a network.

## Work on Muharrir itself

Run `npm run dev` in the repository to open the playground. [CONTRIBUTING.md](https://github.com/jehaad1/muharrir/blob/main/CONTRIBUTING.md) has the rest.
