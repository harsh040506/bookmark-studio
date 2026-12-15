/**
 * Daily backup files for the Windows app.
 *
 * The library lives in the app's own storage, which an uninstall, a reset or a damaged
 * profile can take with it. A dated JSON file in Documents survives all three, is picked up
 * by whatever already backs up that folder (OneDrive does by default), and restores through
 * Import like any other backup. The page builds the file, because only the page can read
 * the library; this module only writes it and keeps the folder from growing forever.
 */
import { promises as fs } from "node:fs";
import path from "node:path";

const NAME = /^bookmark-studio-backup-(\d{4}-\d{2}-\d{2})\.json$/;

/** A week of daily files: enough to go back past a bad day without filling the disk. */
export const KEEP_BACKUPS = 7;

/** Larger than any real library's backup, and the same ceiling Import accepts. */
export const MAX_BACKUP_BYTES = 150 * 1024 * 1024;

/** Where the daily files go: a folder of their own inside the given Documents path. */
export function backupFolder(documents: string): string {
  return path.join(documents, "Bookmark Studio backups");
}

/** What Settings shows about backups: the folder, and when the newest file was written. */
export interface BackupStatus {
  folder: string;
  latestAt: number | null;
}

async function backupFiles(folder: string): Promise<string[]> {
  try {
    return (await fs.readdir(folder)).filter((name) => NAME.test(name)).sort();
  } catch {
    return [];
  }
}

/** Reads the folder for the newest backup file; `latestAt` is null when there is none yet. */
export async function backupStatus(folder: string): Promise<BackupStatus> {
  const files = await backupFiles(folder);
  const latest = files.at(-1);
  if (!latest) return { folder, latestAt: null };
  try {
    return { folder, latestAt: (await fs.stat(path.join(folder, latest))).mtimeMs };
  } catch {
    return { folder, latestAt: null };
  }
}

/**
 * Writes today's file and removes the oldest past {@link KEEP_BACKUPS}.
 *
 * The text goes to a temporary name first and is renamed into place, so a crash or a full
 * disk part-way through leaves yesterday's good file alone instead of a truncated one.
 */
export async function writeBackup(folder: string, text: string, now = Date.now()): Promise<string> {
  if (typeof text !== "string" || !text.startsWith("{")) throw new Error("Not a backup.");
  if (Buffer.byteLength(text) > MAX_BACKUP_BYTES) throw new Error("The backup is too large to write.");
  await fs.mkdir(folder, { recursive: true });
  const day = new Date(now).toISOString().slice(0, 10);
  const target = path.join(folder, `bookmark-studio-backup-${day}.json`);
  const temporary = `${target}.partial`;
  await fs.writeFile(temporary, text, "utf8");
  await fs.rename(temporary, target);
  const files = await backupFiles(folder);
  for (const old of files.slice(0, Math.max(0, files.length - KEEP_BACKUPS))) {
    await fs.rm(path.join(folder, old), { force: true });
  }
  return target;
}
