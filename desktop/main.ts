/**
 * The Windows app: one window showing the library, with the local server built in.
 *
 * The window loads `bookmark-studio://app/`, a scheme of the app's own, and every request to
 * it is answered by the same Express app `npm start` runs (`server/serve.ts`), listening on a
 * random port on 127.0.0.1. The fixed scheme matters more than it looks: the library lives in
 * the page's IndexedDB, which is kept per origin, so loading `http://127.0.0.1:<port>` would
 * start an empty library whenever the port changed.
 */
import "./paths";
import fs from "node:fs";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { app, BrowserWindow, ipcMain, Menu, protocol, session, shell, type Rectangle } from "electron";
import { createServerApp } from "../server/serve";
import { shutdown as shutdownScreenshots } from "../server/screenshot";
import { backupFolder, backupStatus, writeBackup } from "./backups";
import { APP_ORIGIN, APP_SCHEME, isAppUrl, isWebUrl, permissionAllowed, proxyRequest, withPageHeaders } from "./routing";

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true },
  },
]);

if (!app.requestSingleInstanceLock()) app.quit();

// Packed, the website and connector sit outside the archive (`extraResources`), because Claude
// runs the connector as a plain file and can't read inside it.
const resources = app.isPackaged ? process.resourcesPath : __dirname;
const webDir = path.join(resources, "web");
const connectorPath = path.join(resources, "mcp", "bookmark-studio-mcp.mjs");
const boundsFile = path.join(app.getPath("userData"), "window.json");

let server: Server | null = null;
let window: BrowserWindow | null = null;

function startServer(): Promise<number> {
  const express = createServerApp({ clientDir: webDir });
  return new Promise((resolve, reject) => {
    server = express.listen(0, "127.0.0.1", () => resolve((server?.address() as AddressInfo).port));
    server.once("error", reject);
  });
}

function savedBounds(): Partial<Rectangle> {
  try {
    const value = JSON.parse(fs.readFileSync(boundsFile, "utf8")) as Partial<Rectangle>;
    return [value.width, value.height].every((n) => typeof n === "number" && n >= 400) ? value : {};
  } catch {
    return {};
  }
}

function saveBounds(): void {
  if (!window || window.isMinimized()) return;
  try {
    fs.writeFileSync(boundsFile, JSON.stringify(window.getNormalBounds()));
  } catch {
    // Losing the window size is not worth bothering anyone about.
  }
}

function openWindow(): void {
  window = new BrowserWindow({
    width: 1280,
    height: 820,
    ...savedBounds(),
    minWidth: 480,
    minHeight: 400,
    show: false,
    backgroundColor: "#00000000",
    title: "Bookmark Studio",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // Windows and macOS check spelling with their own dictionaries; elsewhere Chromium would
      // download one from Google, which this app promises not to do unasked.
      spellcheck: process.platform === "win32" || process.platform === "darwin",
    },
  });
  window.once("ready-to-show", () => window?.show());
  window.on("close", saveBounds);
  window.on("closed", () => (window = null));

  // Links to the web open in the person's browser; the window only ever shows the library.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isWebUrl(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    if (isAppUrl(url)) return;
    event.preventDefault();
    if (isWebUrl(url)) void shell.openExternal(url);
  });

  void window.loadURL(`${APP_ORIGIN}/`);
}

function buildMenu(): void {
  const isMac = process.platform === "darwin";
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(isMac ? [{ role: "appMenu" as const }] : []),
      { role: "fileMenu" },
      { role: "editMenu" },
      {
        label: "View",
        submenu: [
          { role: "reload" },
          { role: "toggleDevTools" },
          { type: "separator" },
          { role: "resetZoom" },
          { role: "zoomIn" },
          { role: "zoomOut" },
          { type: "separator" },
          { role: "togglefullscreen" },
        ],
      },
      { role: "windowMenu" },
    ]),
  );
}

app.on("second-instance", () => {
  if (!window) return openWindow();
  if (window.isMinimized()) window.restore();
  window.focus();
});

app.whenReady().then(async () => {
  const port = await startServer();
  protocol.handle(APP_SCHEME, async (request) => withPageHeaders(await proxyRequest(request, port)));
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback) => callback(permissionAllowed(permission)));
  session.defaultSession.setPermissionCheckHandler((_contents, permission) => permissionAllowed(permission));
  ipcMain.on("bookmark-studio:paths", (event) => {
    event.returnValue = { connectorPath, exePath: process.execPath };
  });
  // Only the app's own page may write files, so a web page that somehow ended up in a
  // frame cannot fill Documents with whatever it likes.
  const fromApp = (event: Electron.IpcMainInvokeEvent) => isAppUrl(event.senderFrame?.url ?? "");
  // A test run points this elsewhere, so it never writes into a real Documents folder.
  const backups = process.env.BOOKMARK_STUDIO_BACKUP_DIR
    ? path.resolve(process.env.BOOKMARK_STUDIO_BACKUP_DIR)
    : backupFolder(app.getPath("documents"));
  ipcMain.handle("bookmark-studio:backup-status", (event) => (fromApp(event) ? backupStatus(backups) : null));
  ipcMain.handle("bookmark-studio:write-backup", async (event, text: unknown) => {
    if (!fromApp(event)) throw new Error("Not allowed.");
    return writeBackup(backups, text as string);
  });
  ipcMain.handle("bookmark-studio:open-backups", async (event) => {
    if (!fromApp(event)) return;
    fs.mkdirSync(backups, { recursive: true });
    await shell.openPath(backups);
  });
  buildMenu();
  openWindow();
  app.on("activate", () => {
    if (!window) openWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

let stopping = false;
app.on("before-quit", (event) => {
  if (stopping) return;
  stopping = true;
  event.preventDefault();
  // The screenshot browser is a separate process that outlives this one if left running.
  const closed = new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  void Promise.race([
    Promise.all([closed, shutdownScreenshots().catch(() => undefined)]),
    new Promise((resolve) => setTimeout(resolve, 5000)),
  ]).finally(() => app.exit(0));
});
