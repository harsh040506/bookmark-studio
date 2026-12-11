/**
 * What the Windows app tells its page, and nothing more: where the Claude connector is and
 * which program runs it, so Settings → Claude can show a setup that needs no Node.js, and
 * a way to hand it the daily backup file, which only the page can build.
 */
import { contextBridge, ipcRenderer } from "electron";

const paths = ipcRenderer.sendSync("bookmark-studio:paths") as { connectorPath: string; exePath: string };

contextBridge.exposeInMainWorld("bookmarkStudioDesktop", {
  connectorPath: paths.connectorPath,
  exePath: paths.exePath,
  platform: process.platform,
  backups: {
    status: () => ipcRenderer.invoke("bookmark-studio:backup-status"),
    write: (text: string) => ipcRenderer.invoke("bookmark-studio:write-backup", text),
    open: () => ipcRenderer.invoke("bookmark-studio:open-backups"),
  },
});
