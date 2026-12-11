import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { backupFolder, backupStatus, KEEP_BACKUPS, writeBackup } from "../backups";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "bs-backups-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("desktop backups", () => {
  it("names the folder under Documents", () => {
    expect(backupFolder(root)).toBe(path.join(root, "Bookmark Studio backups"));
  });

  it("reports no backup in an empty or missing folder", async () => {
    expect((await backupStatus(path.join(root, "missing"))).latestAt).toBeNull();
  });

  it("writes one dated file per day and keeps a week of them", async () => {
    const folder = backupFolder(root);
    await writeFile(path.join(root, "unrelated.json"), "{}");
    const day = 24 * 60 * 60 * 1000;
    const start = Date.UTC(2026, 0, 1, 12);
    for (let index = 0; index < KEEP_BACKUPS + 3; index += 1) {
      await writeBackup(folder, `{"day":${index}}`, start + index * day);
    }
    await writeBackup(folder, `{"day":"again"}`, start + (KEEP_BACKUPS + 2) * day);
    const files = (await readdir(folder)).sort();
    expect(files).toHaveLength(KEEP_BACKUPS);
    expect(files[0]).toBe("bookmark-studio-backup-2026-01-04.json");
    expect(await readFile(path.join(folder, files.at(-1)!), "utf8")).toBe(`{"day":"again"}`);
    expect((await backupStatus(folder)).latestAt).not.toBeNull();
  });

  it("refuses anything that is not a backup", async () => {
    await expect(writeBackup(backupFolder(root), "hello")).rejects.toThrow("Not a backup.");
  });
});
