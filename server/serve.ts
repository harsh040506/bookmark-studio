/**
 * The API plus the built website, as one Express app.
 *
 * Shared by `npm start` (`server/index.ts`) and the Windows app (`desktop/main.ts`), so the
 * desktop window gets exactly the server the browser gets: same routes, same caching, same
 * marker telling the page an API is there.
 */
import fs from "node:fs/promises";
import path from "node:path";
import express, { type Express } from "express";
import { createApiApp } from "./app";

/**
 * The API, plus the website from `clientDir` when one is given. Without a client folder the
 * result is the bare API, as `server/index.ts` runs it outside production.
 */
export function createServerApp(options: { clientDir?: string | null } = {}): Express {
  const app = createApiApp();
  const clientDir = options.clientDir;
  if (!clientDir) return app;

  /**
   * Static assets, split into two caching regimes.
   *
   * Everything the bundler emits into `assets/` carries a content hash in its filename,
   * so those bytes can never change under a given URL and are safe to cache for a year.
   * Everything else, `index.html` above all, must revalidate, or a deploy leaves
   * browsers holding a shell that references asset URLs which no longer exist.
   *
   * Membership is decided by directory rather than by pattern-matching the hash. Vite's
   * hashes are base64url, not hex, and a regex written against the wrong alphabet fails
   * open: assets silently fall back to `no-cache` and every visit re-downloads the
   * framework.
   */
  const hashedAssets = `${path.sep}assets${path.sep}`;
  app.use(
    express.static(clientDir, {
      index: false,
      // /about and /privacy are about.html and privacy.html, as on the hosted site.
      extensions: ["html"],
      setHeaders: (res, filePath) => {
        res.setHeader(
          "cache-control",
          filePath.includes(hashedAssets)
            ? "public, max-age=31536000, immutable"
            : "no-cache",
        );
      },
    }),
  );

  // SPA fallback. Registered after `/api`, which ends in its own 404 handler, so an
  // unknown API path can never be answered with the HTML shell.
  /*
    The page is marked as served by this server, so the client only probes `/api/ping`
    where an API exists. The same build is also hosted statically (Vercel), where that
    probe could only ever 404 and leave an error in every visitor's console.
  */
  let shell: string | null = null;
  app.get("*", async (_req, res, next) => {
    try {
      shell ??= (await fs.readFile(path.join(clientDir, "index.html"), "utf8")).replace(
        "<head>",
        '<head><meta name="bookmark-studio-server" content="">',
      );
      res.setHeader("cache-control", "no-cache");
      res.type("html").send(shell);
    } catch (error) {
      next(error);
    }
  });
  return app;
}
