// End-to-end check of the Windows app:  npm run build:desktop && npm run test:desktop
//
// Opens the real app with a throwaway library and checks what unit tests cannot. By default it
// opens the unpacked folder (dist/desktop-app) with Electron; set DESKTOP_EXE to the packed
// program (dist/desktop/win-unpacked/Bookmark Studio.exe) to check that instead. On Linux with
// no display, run it under xvfb-run.
//   1. The window loads the library from bookmark-studio://app and finds the built-in server.
//   2. The page gets its security policy, and the server's API answers through the scheme.
//   3. The library is still there after the app is closed and opened again.
//   4. Claude reaches the library: the connector runs on the app's own program (no Node.js),
//      pairs with the window, and a tool call answers from the library.
//   5. Menus close cleanly: a choice leaves no menu or label on screen, and reopening a menu
//      many times never leaves copies behind.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import puppeteer from "puppeteer-core";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const APP_DIR = path.join(ROOT, "dist", "desktop-app");
const ELECTRON = (await import("electron")).default;
const DATA = mkdtempSync(path.join(os.tmpdir(), "bs-desktop-"));
const BACKUPS = path.join(DATA, "backups");
const LINK_KEY = "bookmark-studio:claude-link";

let failures = 0;
const check = (ok, label, detail = "") => {
  console.log(`${ok ? "  ok  " : "  FAIL"} ${label}${detail ? ` (${detail})` : ""}`);
  if (!ok) failures += 1;
};

function freePort() {
  return new Promise((resolve) => {
    const server = createServer();
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function openApp() {
  const port = await freePort();
  const args = [`--remote-debugging-port=${port}`];
  if (!process.env.DESKTOP_EXE) args.push(APP_DIR);
  if (process.platform === "linux") args.unshift("--no-sandbox");
  const child = spawn(process.env.DESKTOP_EXE || ELECTRON, args, { env: { ...process.env, BOOKMARK_STUDIO_DATA_DIR: DATA, BOOKMARK_STUDIO_BACKUP_DIR: BACKUPS }, stdio: "ignore" });
  let browser = null;
  for (let tries = 0; tries < 60 && !browser; tries += 1) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null }).catch(() => null);
  }
  if (!browser) throw new Error("The app didn't open.");
  let page = null;
  for (let tries = 0; tries < 40 && !page; tries += 1) {
    page = (await browser.pages()).find((candidate) => candidate.url().startsWith("bookmark-studio://app"));
    if (!page) await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (!page) throw new Error("The app's window never showed the library.");
  await page.waitForFunction(() => document.querySelector("#root")?.childElementCount > 0, { timeout: 20_000 });
  return {
    page,
    async close() {
      browser.disconnect();
      child.kill();
      await new Promise((resolve) => child.once("exit", resolve));
    },
  };
}

try {
  console.log("[smoke-desktop] first launch");
  let app = await openApp();
  check((await app.page.title()).includes("Bookmark Studio"), "the window shows the library");

  const ping = await app.page.evaluate(async () => (await fetch("/api/ping")).json());
  check(ping.ok === true, "the built-in server answers through the app's scheme");

  const csp = await app.page.evaluate(async () => (await fetch("/")).headers.get("content-security-policy") ?? "");
  check(csp.includes("script-src 'self'") && csp.includes("ws://127.0.0.1:41575"), "the page gets its security policy");

  const blocked = await app.page.evaluate(async () => {
    try {
      await fetch("https://example.com/");
      return false;
    } catch {
      return true;
    }
  });
  check(blocked, "the page can't reach other sites directly");

  await app.page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open("bs-smoke", 1);
        open.onupgradeneeded = () => open.result.createObjectStore("rows");
        open.onsuccess = () => {
          const tx = open.result.transaction("rows", "readwrite");
          tx.objectStore("rows").put("kept", "row");
          tx.oncomplete = () => resolve(undefined);
          tx.onerror = () => reject(tx.error);
        };
        open.onerror = () => reject(open.error);
      }),
  );
  await app.close();

  console.log("[smoke-desktop] second launch");
  app = await openApp();
  const kept = await app.page.evaluate(
    () =>
      new Promise((resolve) => {
        const open = indexedDB.open("bs-smoke", 1);
        open.onsuccess = () => {
          const request = open.result.transaction("rows").objectStore("rows").get("row");
          request.onsuccess = () => resolve(request.result ?? null);
          request.onerror = () => resolve(null);
        };
        open.onerror = () => resolve(null);
      }),
  );
  check(kept === "kept", "the library is still there after reopening");

  const desktop = await app.page.evaluate(() => globalThis.bookmarkStudioDesktop ?? null);
  check(Boolean(desktop?.connectorPath && desktop?.exePath), "the window knows where the connector is");

  const backup = await app.page.evaluate(async () => {
    const api = globalThis.bookmarkStudioDesktop?.backups;
    if (!api) return null;
    const written = await api.write(JSON.stringify({ exportedAt: Date.now(), folders: [], boards: [], bookmarks: [] }));
    const status = await api.status();
    return { written, latestAt: status?.latestAt ?? null };
  });
  check(
    Boolean(backup?.latestAt) && typeof backup?.written === "string" && backup.written.startsWith(BACKUPS) && existsSync(backup.written),
    "the daily backup file is written to its folder",
  );

  console.log("[smoke-desktop] Claude");
  const key = "c".repeat(64);
  // As if switched on in Settings → Claude; the reload starts the link with it on.
  await app.page.evaluate(
    (storageKey, value) => localStorage.setItem(storageKey, JSON.stringify({ enabled: true, key: value, allowChanges: true })),
    LINK_KEY,
    key,
  );
  await app.page.reload();
  await app.page.waitForFunction(() => document.querySelector("#root")?.childElementCount > 0, { timeout: 20_000 });
  // Exactly what Settings → Claude hands out: the app's own program, running the connector.
  const transport = new StdioClientTransport({
    command: desktop.exePath,
    args: [desktop.connectorPath],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", BOOKMARK_STUDIO_KEY: key },
    stderr: "ignore",
  });
  const client = new Client({ name: "smoke", version: "1" });
  await client.connect(transport);
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args });
    return { error: result.isError === true, text: result.content[0]?.text ?? "" };
  };
  // The connector may start listening after the window's first dial; the window redials
  // every half minute.
  let overview = await call("library_overview");
  for (let tries = 0; tries < 40 && overview.error; tries += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    overview = await call("library_overview");
  }
  check(!overview.error, "Claude pairs with the app and reads the library", overview.error ? overview.text.slice(0, 160) : "");

  const saved = await call("save_bookmark", { url: "https://example.com/smoke-desktop", title: "Smoke test page" });
  check(!saved.error, "Claude can save a bookmark when changes are allowed", saved.error ? saved.text.slice(0, 160) : "");
  const found = await call("search_bookmarks", { query: "smoke test page" });
  check(!found.error && found.text.includes("smoke-desktop"), "the saved bookmark is found again");
  const onScreen = await app.page
    .waitForFunction(() => document.body.innerText.includes("Smoke test page"), { timeout: 10_000 })
    .then(() => true, () => false);
  check(onScreen, "the window shows what Claude saved without a reload");
  await client.close();

  console.log("[smoke-desktop] menus and labels");
  const page = app.page;
  await page.bringToFront();
  const leftovers = () =>
    page.evaluate(() => ({
      menus: document.querySelectorAll("[role=menu]").length,
      tooltips: document.querySelectorAll("[role=tooltip]").length,
      layers: document.querySelectorAll("[data-radix-popper-content-wrapper]").length,
    }));
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const menuGone = () => page.waitForFunction(() => !document.querySelector("[role=menu]"), { timeout: 5000 });
  const openMenu = async (label) => {
    await menuGone();
    await page.click(`[aria-label="${label}"]`);
    await page.waitForSelector('[role=menu][data-state="open"]', { timeout: 5000 });
  };

  // Choosing from a menu hands focus back to its button; the button's label must not stay up.
  for (const choice of ["Dark", "Light", "System"]) {
    await openMenu("Theme");
    const box = await page.evaluate((text) => {
      const item = [...document.querySelectorAll('[role=menu][data-state="open"] [role^=menuitem]')].find((el) =>
        el.textContent.trim().startsWith(text),
      );
      const rect = item?.getBoundingClientRect();
      return rect ? { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 } : null;
    }, choice);
    if (!box) throw new Error(`The theme menu has no ${choice} item.`);
    await page.mouse.click(box.x, box.y);
    await menuGone();
  }
  await page.mouse.move(400, 400);
  await pause(1000);
  let left = await leftovers();
  check(left.menus === 0 && left.tooltips === 0 && left.layers === 0, "a menu choice leaves no menu or label behind", JSON.stringify(left));

  // Opening and closing the same menus again and again leaves nothing stacked up.
  for (let round = 0; round < 3; round += 1) {
    for (const label of ["Add", "Theme", "More"]) {
      await openMenu(label);
      await page.keyboard.press("Escape");
    }
  }
  await menuGone();
  await page.mouse.move(400, 400);
  await pause(1000);
  left = await leftovers();
  check(left.menus === 0 && left.layers <= 1, "reopening menus never stacks them", JSON.stringify(left));
  await app.close();
} catch (error) {
  console.error(error);
  failures += 1;
} finally {
  rmSync(DATA, { recursive: true, force: true });
}

console.log(failures ? `[smoke-desktop] ${failures} failed` : "[smoke-desktop] all passed");
process.exit(failures ? 1 : 0);
