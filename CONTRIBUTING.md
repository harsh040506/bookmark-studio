# Contributing

Thanks for helping. Bookmark Studio is a small, opinionated codebase, and these notes keep it that way. The [README](README.md) describes the product; this file describes how to change it safely.

## Setup

```bash
git clone https://github.com/harsh040506/bookmark-studio.git
cd bookmark-studio
npm install
npm run dev        # the app and the local API at http://localhost:5173
```

You need Node.js 22.12 or newer. Chrome or Edge is optional; it is only used for screenshot previews and the smoke test. To try the Firefox build, run `npm run build:extension` and load `dist/extension-firefox` from `about:debugging`.

## How it fits together

One TypeScript codebase ships four ways:

- **Website / PWA** (`dist/web`), hosted statically on Vercel.
- **Browser extension** (`dist/extension` for Chromium browsers, `dist/extension-firefox` for Firefox 128+), Manifest V3.
- **Local server** (`dist/server`), Express plus puppeteer-core, serving the website build and an `/api` for page reading, link checks and screenshots.
- **Windows app** (`dist/desktop-app`, packed by electron-builder into `dist/desktop`), Electron running the same server in-process and showing the website build from its own `bookmark-studio://app` scheme.

`src/lib/runtime.ts` decides at load which backend answers network questions. The library itself always lives on the person's device (IndexedDB, `src/lib/db.ts`). There is no account, no remote database and no analytics. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains the whole design.

| Path | Contents |
| --- | --- |
| `src/App.tsx`, `src/components/` | The interface. `components/ui/` holds the design-system controls |
| `src/hooks/useLibrary.ts` | Puts the library hooks together. `hooks/library/core.ts` holds state and `commit` (every change, with undo); `browser-sync`, `import-export`, `editing` and `background-work` add their actions |
| `src/lib/` | Engine, search, import (`lib/import/`), search by meaning (`lib/meaning/`), storage, sync, network guard, logging |
| `src/ext/` | Extension service worker, save panel, right-click menu and bridge |
| `src/styles/` | Design tokens and component CSS. The only styling source |
| `server/` | Local server: routes, SSRF-safe fetch, tab pool, circuit breaker, logs. `serve.ts` is the server with the website, shared by `npm start` and the Windows app. `server/mcp/` is the Claude connector |
| `desktop/` | The Windows app: Electron main process, preload, request routing, daily backups, installer settings |
| `shared/` | Types, the private-address classifier, the connector protocol and the version, shared by client and server |
| `site/` | The public pages (about, privacy, 404), their CSS and JS, and the content they are generated from |
| `scripts/` | Build steps, smoke tests, icon and media capture, Firefox signing |
| `public/` | Static files copied into the website build, including `og/` and `media/` images |
| `docs/` | Architecture, design rules, hosting, README media |

## Commands

```bash
npm run dev          # app + local API on http://localhost:5173
npm run check        # TypeScript for the app, the server and the Windows app
npm test             # Vitest unit tests (src, server, desktop, site)
npm run build        # website, extension (Chrome and Firefox), server
npm run build:mcp    # the Claude connector, dist/mcp/bookmark-studio-mcp.mjs
npm run check:site   # the built public pages: tags, links, sitemap, structured data, size budgets
npm run test:smoke   # real Chrome: loads the extension and the website and drives both
npm run desktop      # builds the Windows app's folder and opens it (any system)
npm run dist:win     # the Windows installer (on Windows, or anywhere with Wine)
npm run test:desktop # opens the built app with a throwaway library and checks it end to end
npm run media        # re-shoots README and site images (needs the build, Chrome, and `npm i --no-save sharp`)
```

## Before you open a pull request

Run `check`, `test`, `build` and `check:site`, and `test:smoke` if you have Chrome. CI runs all of them on every pull request. If you change the Windows app (`desktop/`), `npm run test:desktop` checks it end to end, and CI runs it on Windows too.

## Ground rules

- **Local-first.** Nothing leaves the person's device except requests to the sites in their own library, and only when a backend (the extension, the Windows app or the local server) is connected. The two exceptions are opt-in and off until the person switches them on: the search-by-meaning model download and the Claude connection. No analytics, telemetry, third-party scripts, fonts or CDNs. The website's Content Security Policy (`vercel.json`) enforces `'self'` only.
- **No cloud AI.** Categories come from rules and a topic vocabulary (`src/lib/classify.ts`), similarity from TF-IDF and perceptual hashes. Search by meaning (`src/lib/meaning`) is a static embedding model that runs on the device; its two files are fetched once from Hugging Face by `model-files.ts`, never by the service worker, and never with a bookmark or a query attached. The Claude connector (`server/mcp`, `src/lib/claude-link.ts`, `src/lib/mcp-ops.ts`) is local-only (127.0.0.1, paired by key) and answers only what Claude asks. Keep both that way.
- **Network access goes through `src/lib/api.ts`**, never a direct cross-origin `fetch` in a component. On the server, every outbound request goes through `server/safe-fetch.ts`.
- **Never more than five browser pages loading at once**, and a browser is fully closed before another opens. `server/tab-pool.ts` and the window gate in `src/ext/background.ts` enforce this.
- **No unhandled promises in the extension.** A promise the service worker doesn't await goes through `settle` (`src/ext/settle.ts`), so a failure is logged by name instead of landing on the browser's extension errors page. `npm run test:smoke` fails if the worker raises an unhandled error.
- **Scale matters.** Nothing in `App.tsx` may `map`, `filter` or `sort` the whole library. Ask the selection engine (`src/lib/engine.ts`) for a subset. Libraries of 100,000 bookmarks must stay responsive.
- **Folder trees are walked with loops, never recursion**, through the helpers in `src/lib/library.ts`. A tree can arrive thousands of levels deep, or with loops, from a backup or the browser. Choosing a folder in the interface is always `src/components/app/folder-picker.tsx`, never a plain select: there can be thousands.
- **Storage goes through `src/lib/db.ts`.** It stamps every write and leaves a tombstone for every delete, which is how the website and the extension keep one library (`src/lib/replica.ts`, `replication.ts`). Failed writes are tracked and retried by `writeKeyed`, and records read back are repaired by `src/lib/repair.ts`; extend it when the record shape changes.
- **Undo covers destructive actions.** Changes a person makes go through `commit` in `src/hooks/library/core.ts`, which sets `changedAt`; background results must not. With no window open (the save panel, the right-click menu, shortcuts, Claude), reads and writes go through `HeadlessLibrary` in `src/lib/headless.ts`, which keeps the same rules.
- **The design system is the only design system.** Tokens from `src/styles/tokens.css`, controls from `src/components/ui/`, icons from `src/components/icons.tsx` (Hugeicons). Don't hard-code colours, add fonts or mix in another icon set. See [docs/DESIGN.md](docs/DESIGN.md). Both themes must work.
- **Public pages are generated.** Edit `site/content.mjs`, not the HTML in `dist/`. Titles and descriptions stay unique, and every claim must be true of the code.
- **Comments explain why.** Every exported function and type has a short doc comment saying what it is for. Keep doing that, and keep comments true when the code changes.

## Safety

- Imported files are untrusted. Importers allow only `http`, `https` and `ftp` URLs.
- Don't log full URLs: use `src/lib/log.ts` (client) and `server/log.ts` (server), which cut addresses to the site name.
- Don't commit secrets, `.env` files, real bookmark exports, or anything under `.cache/` or `dist/`.
- The local server binds to `127.0.0.1` by default. Don't change that default.
- The Windows app's window shows only `bookmark-studio://app`; every other link opens in the person's browser, and a page is granted no permission but the clipboard and keeping storage (`desktop/routing.ts`). Keep `contextIsolation` and `sandbox` on, and keep the preload limited to the two paths it shares and the backup calls, which answer only the app's own page (`desktop/backups.ts`).

## Releasing

The version is written in `package.json` (and its lockfile), `shared/version.ts`, the README badge and the top heading of `CHANGELOG.md`. `server/__tests__/version.test.ts` fails if they disagree. The extension's manifest takes its version from `package.json` at build time. Mozilla signs each Firefox version number once, so raise the version before signing again.

The repository's social preview image is `docs/media/social-preview.jpg` (1280×640). GitHub doesn't read it from the repository, so after changing it, upload it again under Settings → General → Social preview.

## Reporting bugs

Open an issue with your browser and version, how you run the app (website, extension, Windows app or local server), what you expected, and what happened. Please never attach your real bookmarks file. A small made-up export that reproduces the problem is perfect.

## Licence of contributions

Bookmark Studio is published under the [PolyForm Noncommercial License 1.0.0](LICENSE). By opening a pull request, you agree that your contribution is published under the same licence, and that the copyright holder may also license it to others on other terms, including commercial ones. If you can't agree to that, please say so in the pull request before it is merged.

## Security

Please report vulnerabilities privately. See [SECURITY.md](SECURITY.md).
