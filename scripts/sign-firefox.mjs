// Gets the Firefox build signed by Mozilla so it stays installed after Firefox restarts.
//
// Signing for self-distribution ("unlisted") is free and puts nothing on addons.mozilla.org:
// Mozilla checks the files, signs them and hands back an .xpi that installs in any Firefox.
// It needs a free Firefox account and an API key from
// https://addons.mozilla.org/developers/addon/api/key/ in WEB_EXT_API_KEY and WEB_EXT_API_SECRET.
//
// Mozilla signs each version once, so bump the version (see "Releasing" in CONTRIBUTING.md)
// before signing again.
//
//   npm run build:extension && npm run sign:firefox
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = path.join(ROOT, "dist", "extension-firefox");
const STAGING = path.join(ROOT, "dist", "firefox-signed");
const TARGET = path.join(ROOT, "dist", "bookmark-studio-extension-firefox.xpi");

if (!process.env.WEB_EXT_API_KEY || !process.env.WEB_EXT_API_SECRET) {
  console.error(
    "[sign-firefox] Set WEB_EXT_API_KEY and WEB_EXT_API_SECRET first. Both come from\n" +
      "  https://addons.mozilla.org/developers/addon/api/key/ (free, needs a Firefox account).",
  );
  process.exit(1);
}
if (!existsSync(path.join(SOURCE, "manifest.json"))) {
  console.error("[sign-firefox] No Firefox build yet. Run `npm run build:extension` first.");
  process.exit(1);
}

rmSync(STAGING, { recursive: true, force: true });
mkdirSync(STAGING, { recursive: true });

// The keys travel in the environment, never on the command line, so they stay out of
// process listings and CI logs.
const result = spawnSync(
  "npx",
  ["--yes", "web-ext@10", "sign", "--channel", "unlisted", "--source-dir", SOURCE, "--artifacts-dir", STAGING],
  { stdio: "inherit", env: process.env, shell: process.platform === "win32" },
);
if (result.status !== 0) {
  console.error("[sign-firefox] Mozilla did not sign it. The messages above say why.");
  process.exit(result.status ?? 1);
}

const signed = readdirSync(STAGING).find((name) => name.endsWith(".xpi"));
if (!signed) {
  console.error("[sign-firefox] Signing finished but no .xpi came back.");
  process.exit(1);
}
renameSync(path.join(STAGING, signed), TARGET);
rmSync(STAGING, { recursive: true, force: true });
console.log(`[sign-firefox] Signed: ${path.relative(ROOT, TARGET)}. Open it in Firefox (File → Open File) to install.`);
