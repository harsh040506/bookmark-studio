# AGENTS.md

Notes for coding agents (and people) working in this repository. The README describes the product; this file describes how to change it safely.

## What this is

Bookmark Studio is a local-first bookmark manager. One TypeScript codebase ships four ways:

- **Website / PWA** (`dist/web`), hosted statically on Vercel.
- **Browser extension** (`dist/extension` for Chromium browsers, `dist/extension-firefox` for Firefox 128+), Manifest V3.
- **Local server** (`dist/server`), Express plus puppeteer-core, serving the website build and an `/api` for page reading, link checks and screenshots.
- **Windows app** (`dist/desktop-app`, packed by electron-builder into `dist/desktop`), Electron running the same server in-process and showing the website build from its own `bookmark-studio://app` scheme (`desktop/`).

`src/lib/runtime.ts` decides at load which backend answers network questions. The library itself always lives in the user's browser (IndexedDB, `src/lib/db.ts`). There is no account, no remote database and no analytics.

## Layout

| Path | Contents |
| --- | --- |
| `src/App.tsx`, `src/components/` | The interface. `components/ui/` are the design-system controls |
| `src/hooks/useLibrary.ts` | Puts the library hooks together. `hooks/library/core.ts` holds state and `commit` (every mutation, with undo); `browser-sync`, `import-export`, `editing` and `background-work` add their actions |
| `src/lib/` | Engine, search, import (`lib/import/`), storage, sync, network guard, logging |
| `src/ext/` | Extension service worker and bridge |
| `src/styles/` | Design tokens and component CSS. The only styling source |
| `server/` | Local server: routes, SSRF-safe fetch, tab pool, circuit breaker, logs. `serve.ts` is the server with the website, shared by `npm start` and the Windows app |
| `desktop/` | The Windows app: Electron main process, preload, request routing, daily backups, installer settings |
| `shared/` | Types (`types.ts`) and the private-address classifier (`ip.ts`), shared by client and server |
| `site/` | The public pages (about, privacy, 404), their CSS and JS, and the content they are generated from |
| `scripts/` | Build steps, the smoke test, icon and media capture |
| `public/` | Static files copied into the website build, including `og/` and `media/` images |
| `docs/` | Architecture, design rules, README media |

## Commands

```bash
npm install
npm run dev          # app + local API on http://localhost:5173
npm run check        # TypeScript for client and server
npm test             # Vitest unit tests (src/**, server/**, site/**)
npm run build        # web, extension (Chrome and Firefox), server
npm run check:site   # verifies the built public site: tags, links, sitemap, JSON-LD, budgets
npm run test:smoke   # real Chrome: loads the extension and the website (needs Chrome or Edge)
npm run desktop      # builds the Windows app's folder and opens it (any system)
npm run dist:win     # the Windows installer (on Windows, or anywhere with Wine)
npm run test:desktop # opens the built app with a throwaway library and checks it, Claude included (xvfb-run on Linux)
npm run media        # re-shoots README and site images (needs the build, Chrome, and `npm i --no-save sharp`)
```

Run `check`, `test`, `build` and `check:site` before calling a change done. CI runs the same.

**Releasing:** the version is written in `package.json` (and its lockfile), `shared/version.ts`, the README badge and the top heading of `CHANGELOG.md`. `server/__tests__/version.test.ts` fails if they disagree.

## Rules that matter

- **Nothing leaves the browser** except requests to sites in the user's own library, and only when a backend is connected. No analytics, telemetry, third-party scripts, fonts or CDNs. The website's Content Security Policy (`vercel.json`) enforces `'self'` only.
- **No cloud AI.** Classification is rules and a topic vocabulary (`src/lib/classify.ts`); similarity is TF-IDF and perceptual hashes. Search by meaning (`src/lib/meaning`) is a static embedding model that runs on the device, off until switched on; its two files are the only download not to a library site, fetched once from Hugging Face by `model-files.ts` and never by the service worker. Keep it opt-in, keep it on-device, and never send a bookmark or a query with that request. The one way out to a model is the Claude connector (`server/mcp`, `src/lib/claude-link.ts` with its hosts `src/ext/mcp-link.ts` and `src/lib/desktop-link.ts`, `src/lib/mcp-ops.ts`): off until the person switches it on in Settings → Claude, local-only (127.0.0.1, paired by key), and it answers only what Claude asks. Keep it that way: nothing reaches Claude unless Claude asked for it.
- **Network access goes through `src/lib/api.ts`**, never a direct cross-origin `fetch` in a component. On the server, every outbound request goes through `server/safe-fetch.ts`.
- **Never more than five browser pages loading at once**, and a browser is fully closed before another opens. `server/tab-pool.ts` and the window gate in `src/ext/background.ts` enforce this; don't bypass them.
- **No unhandled promises in the extension.** A promise the service worker doesn't await goes through `settle` (`src/ext/settle.ts`), so a failure is logged with a name instead of landing on the browser's extension errors page. `npm run test:smoke` fails if the worker raises an unhandled error.
- **Scale:** nothing in `App.tsx` may map, filter or sort the whole library. Ask `src/lib/engine.ts` for subsets. Libraries of 100k bookmarks must stay responsive.
- **Folder trees are walked with loops, never recursion**, and through the helpers in `src/lib/library.ts` (paths, totals, subtrees, ancestors, `folderMoveProblem`). A tree can arrive thousands of levels deep or with loops from a backup, the browser or the other copy. Choosing a folder in the interface is always `src/components/app/folder-picker.tsx`, never a plain select: there can be thousands.
- **Storage writes** go through `writeKeyed` in `src/lib/db.ts` so failed writes are tracked and retried. Records read back are repaired by `src/lib/repair.ts`; extend it when the record shape changes.
- **One library, two copies.** The website and the extension each store the library and swap changes (`src/lib/replica.ts`, `replication.ts`). Every write is stamped in `db.ts` and every delete leaves a tombstone, so never write or delete library records around the `db.ts` functions. Person-made changes go through `commit`, which sets `changedAt`; background results must not. With no window open (the toolbar save panel, the right-click menu, shortcuts), reads and writes go through `HeadlessLibrary` in `src/lib/headless.ts`, which keeps the same rules.
- **Design system only.** Tokens from `src/styles/tokens.css`, controls from `src/components/ui/`, icons from `src/components/icons.tsx`. See `docs/DESIGN.md`. Both themes must work.
- **Public pages are generated.** Edit `site/content.mjs`, not the HTML in `dist/`. Titles and descriptions must stay unique, and every claim must be true of the code.
- **Comments explain why**, not what.

## Safety

- Imported files are untrusted. Importers allow only `http`, `https` and `ftp` URLs.
- Don't log full URLs: use `src/lib/log.ts` (client) and `server/log.ts` (server), which cut addresses to the site name.
- Don't commit secrets, `.env` files, real bookmark exports, or anything under `.cache/` or `dist/`.
- The local server binds to `127.0.0.1` by default. Don't change that default.
- The Windows app's window shows only `bookmark-studio://app`; every other link opens in the person's browser, and it grants a page no permission but the clipboard and keeping storage (`desktop/routing.ts`). Keep `contextIsolation` and `sandbox` on and the preload limited to the two paths it shares and the three backup calls, which answer only the app's own page (`desktop/backups.ts`).
