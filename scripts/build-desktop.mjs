// Builds the Windows app's folder, dist/desktop-app, from the website build (dist/web) and the
// Claude connector (dist/mcp). `npm run desktop` opens it; `npm run dist:win` packs it into an
// installer with electron-builder.
//
// The main process is bundled into one file with every server dependency inside it, so the
// packed app carries no node_modules folder at all.
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "dist", "desktop-app");
const pkg = JSON.parse(await import("node:fs/promises").then((fs) => fs.readFile(path.join(ROOT, "package.json"), "utf8")));

for (const needed of ["dist/web/index.html", "dist/mcp/bookmark-studio-mcp.mjs"]) {
  if (!existsSync(path.join(ROOT, needed))) {
    console.error(`[build-desktop] ${needed} is missing. Run npm run build:web and npm run build:mcp first.`);
    process.exit(1);
  }
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const common = {
  bundle: true,
  platform: "node",
  target: "node22",
  format: "cjs",
  // ws loads these native speed-ups if present and works without them.
  external: ["electron", "bufferutil", "utf-8-validate"],
  minify: true,
  legalComments: "none",
  logLevel: "warning",
};

await build({ ...common, entryPoints: [path.join(ROOT, "desktop", "main.ts")], outfile: path.join(OUT, "main.cjs") });
await build({ ...common, entryPoints: [path.join(ROOT, "desktop", "preload.ts")], outfile: path.join(OUT, "preload.cjs") });

cpSync(path.join(ROOT, "dist", "web"), path.join(OUT, "web"), { recursive: true });
cpSync(path.join(ROOT, "dist", "mcp"), path.join(OUT, "mcp"), { recursive: true });

writeFileSync(
  path.join(OUT, "package.json"),
  JSON.stringify(
    {
      name: "bookmark-studio",
      productName: "Bookmark Studio",
      version: pkg.version,
      description: "A local-first bookmark manager and knowledge base.",
      license: pkg.license,
      author: "Bookmark Studio contributors",
      homepage: pkg.homepage,
      main: "main.cjs",
    },
    null,
    2,
  ),
);

console.log(`[build-desktop] ${path.relative(ROOT, OUT)}`);
