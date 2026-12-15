// Builds the Claude connector (server/mcp) into one file with nothing to install:
// dist/mcp/bookmark-studio-mcp.mjs. Node 22 runs it directly. The extension build runs this
// and ships the file, so Settings → Claude offers the connector that matches the extension.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** The built connector's path. The extension build imports it to copy the file it ships. */
export const OUT = path.join(ROOT, "dist", "mcp", "bookmark-studio-mcp.mjs");
mkdirSync(path.dirname(OUT), { recursive: true });

await build({
  entryPoints: [path.join(ROOT, "server", "mcp", "main.ts")],
  outfile: OUT,
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  // ws loads these native speed-ups if present and works without them.
  external: ["bufferutil", "utf-8-validate"],
  // Some bundled packages are CommonJS and call require().
  banner: { js: "import { createRequire as __bsCreateRequire } from 'node:module'; const require = __bsCreateRequire(import.meta.url);" },
  minify: true,
  legalComments: "none",
  logLevel: "warning",
});

console.log(`[build-mcp] ${path.relative(ROOT, OUT)}`);
