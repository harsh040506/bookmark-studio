/**
 * The library without a screen: what the toolbar popup, the right-click menu and the AI
 * assistants read and write. Runs against a real (fake-indexeddb) database.
 */
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Bookmark } from "../../../shared/types";

type Headless = typeof import("../headless");
type Db = typeof import("../db");

let headless: Headless;
let db: Db;

beforeEach(async () => {
  vi.resetModules();
  globalThis.indexedDB = new IDBFactory();
  db = await import("../db");
  headless = await import("../headless");
});

describe("bookmarkForSave", () => {
  it("builds a row the way the Add dialog does", () => {
    const row = headless.bookmarkForSave(
      { url: "example.com/post", title: "  A post ", tags: ["#Design", "design", " UI "], note: " why " },
      new Map(),
      1000,
    );
    expect(row.url).toBe("https://example.com/post");
    expect(row.title).toBe("A post");
    expect(row.domain).toBe("example.com");
    expect(row.tags).toEqual(["design", "ui"]);
    expect(row.note).toBe("why");
    expect(row.changedAt).toBe(1000);
    expect(row.importedAt).toBe(1000);
    expect(row.id.startsWith("bmk_")).toBe(true);
    expect(row.health.status).toBe("unchecked");
  });

  it("refuses addresses that cannot be saved", () => {
    expect(() => headless.bookmarkForSave({ url: "javascript:alert(1)" }, new Map())).toThrow();
    expect(() => headless.bookmarkForSave({ url: "chrome://settings" }, new Map())).toThrow();
  });

  it("marks a saved picture as an image and keeps only web addresses for previews", () => {
    const image = headless.bookmarkForSave({ url: "https://cdn.example/a.png", kind: "image" }, new Map());
    expect(image.kind).toBe("image");
    expect(image.preview.imageUrl).toBe("https://cdn.example/a.png");
    const sneaky = headless.bookmarkForSave({ url: "https://example.com", imageUrl: "javascript:x" }, new Map());
    expect(sneaky.preview.imageUrl).toBeUndefined();
  });

  it("falls back to the site name for an empty title", () => {
    expect(headless.bookmarkForSave({ url: "https://www.example.org/x" }, new Map()).title).toBe("example.org");
  });
});

describe("parseTagText", () => {
  it("splits on commas, new lines and hashes", () => {
    expect(headless.parseTagText("design, UI\nread later #inspiration")).toEqual(["design", "ui", "read later", "inspiration"]);
  });
});

describe("HeadlessLibrary", () => {
  it("saves once and finds the same page again under another spelling", async () => {
    const library = new headless.HeadlessLibrary();
    const first = await library.save({ url: "https://example.com/a?utm_source=x", title: "A" });
    expect(first.created).toBe(true);
    const again = await library.save({ url: "http://www.example.com/a" });
    expect(again.created).toBe(false);
    expect(again.bookmark.id).toBe(first.bookmark.id);
    const stored = await db.getBookmarks([first.bookmark.id]);
    expect(stored[0].title).toBe("A");
    expect(await library.findByUrl("example.com/a")).not.toBeNull();
  });

  it("tells the caller about every write", async () => {
    const afterWrite = vi.fn();
    const library = new headless.HeadlessLibrary({ afterWrite });
    const { bookmark } = await library.save({ url: "https://example.com/b" });
    expect(afterWrite).toHaveBeenCalledWith({ changed: [bookmark.id], removed: [], shell: false });
    await library.createFolder("Reading");
    expect(afterWrite).toHaveBeenLastCalledWith({ changed: [], removed: [], shell: true });
  });

  it("tells its own page's screen about writes when it runs inside the app", async () => {
    const sync = await import("../sync");
    const heard: string[][] = [];
    const stop = sync.subscribeSync((notice) => {
      if (notice.kind === "commit") heard.push(notice.changed);
    });
    const outside = new headless.HeadlessLibrary();
    await outside.save({ url: "https://example.com/outside" });
    expect(heard).toEqual([]);
    const inPage = new headless.HeadlessLibrary({ inPage: true });
    const { bookmark } = await inPage.save({ url: "https://example.com/in-page" });
    stop();
    expect(heard).toEqual([[bookmark.id]]);
  });

  it("saves tabs into a folder, skipping repeats and pages already saved", async () => {
    const library = new headless.HeadlessLibrary();
    await library.save({ url: "https://one.example/" });
    const folder = await library.createFolder("Tabs");
    const result = await library.saveMany(
      [
        { url: "https://one.example/" },
        { url: "https://two.example/" },
        { url: "https://two.example/#top" },
        { url: "file:///etc/passwd" },
      ],
      folder.id,
    );
    expect(result.saved.map((row) => row.url)).toEqual(["https://two.example/"]);
    expect(result.skipped).toBe(3);
    expect(result.saved[0].folderId).toBe(folder.id);
  });

  it("refuses a folder that does not exist", async () => {
    const library = new headless.HeadlessLibrary();
    await expect(library.save({ url: "https://x.example", folderId: "fld_nope" })).rejects.toThrow(/no folder/);
  });

  it("searches with the same engine as the search box", async () => {
    const library = new headless.HeadlessLibrary();
    await library.save({ url: "https://a.example/", title: "Typography handbook", tags: ["design"] });
    await library.save({ url: "https://b.example/", title: "Gardening notes", tags: ["home"] });
    const found = await library.search({ query: "typography" });
    expect(found.items.map((row) => row.title)).toEqual(["Typography handbook"]);
    const tagged = await library.search({ query: "tag:home" });
    expect(tagged.total).toBe(1);
    const corrected = await library.search({ query: "typograpy" });
    expect(corrected.items.length).toBe(1);
    expect(corrected.corrections[0]).toMatchObject({ from: "typograpy" });
  });

  it("blends in matches by meaning when the model is there, and only then", async () => {
    const { modelFromFiles } = await import("../meaning/model-files");
    const fixture = await import("../meaning/__tests__/fixture");
    const model = modelFromFiles(fixture.tokenizerBytes(), fixture.modelBytes());
    const meaningModel = vi.fn(async () => model);
    const library = new headless.HeadlessLibrary({ meaningModel });
    await library.save({ url: "https://air.example/", title: "Budget airline deals" });
    await library.save({ url: "https://food.example/", title: "Pasta recipe" });

    const byMeaning = await library.search({ query: "cheap flights" });
    expect(byMeaning.byMeaning).toBe(true);
    expect(byMeaning.items[0].title).toBe("Budget airline deals");
    expect(byMeaning.items.map((row) => row.title)).not.toContain("Pasta recipe");

    const wordsOnly = await library.search({ query: "cheap flights", byMeaning: false });
    expect(wordsOnly.total).toBe(0);
    expect(wordsOnly.byMeaning).toBe(false);

    // A filter-only query has no words to mean anything, so the model is not asked.
    meaningModel.mockClear();
    await library.search({ query: "tag:none" });
    expect(meaningModel).not.toHaveBeenCalled();
  });

  it("finds bookmarks in a folder and everything under it", async () => {
    const library = new headless.HeadlessLibrary();
    const top = await library.createFolder("Work");
    const inner = await library.createFolder("Clients", top.id);
    await library.save({ url: "https://in.example/", folderId: inner.id });
    await library.save({ url: "https://out.example/" });
    expect((await library.search({ folderId: top.id })).total).toBe(1);
    expect((await library.search({ folderId: top.id, includeSubfolders: false })).total).toBe(0);
    expect((await library.search({ folderId: inner.id, includeSubfolders: false })).total).toBe(1);
    const folders = await library.folders();
    expect(folders.map((folder) => folder.path)).toEqual(["Work", "Work / Clients"]);
    expect(folders.find((folder) => folder.id === inner.id)?.count).toBe(1);
  });

  it("changes rows as the person's change and reports ids it could not find", async () => {
    const library = new headless.HeadlessLibrary();
    const { bookmark } = await library.save({ url: "https://c.example/", tags: ["one"] });
    const before = bookmark.changedAt ?? 0;
    await new Promise((resolve) => setTimeout(resolve, 2));
    const result = await library.patch(
      [bookmark.id, "missing"],
      (row: Bookmark) => ({ ...row, tags: [...row.tags, "two"] }),
      { kind: "tag", summary: "Tagged" },
    );
    expect(result.missing).toEqual(["missing"]);
    expect(result.updated[0].tags).toEqual(["one", "two"]);
    expect(result.updated[0].changedAt).toBeGreaterThan(before);
    expect((await library.tags()).map((entry) => entry.tag)).toEqual(["one", "two"]);
  });

  it("will not move a folder into itself", async () => {
    const library = new headless.HeadlessLibrary();
    const top = await library.createFolder("A");
    const inner = await library.createFolder("B", top.id);
    await expect(library.moveFolder(top.id, inner.id)).rejects.toThrow();
  });

  it("names a tabs folder by the moment", () => {
    expect(headless.tabsFolderName(new Date(2026, 11, 11, 14, 5))).toBe("Tabs · 11 Dec 2026, 14:05");
  });

  it("repeats changes to the browser's own bookmarks in the browser", async () => {
    const browser = {
      moveBookmark: vi.fn(async () => true),
      retitleBookmark: vi.fn(async () => true),
      removeBookmark: vi.fn(async () => true),
      moveFolder: vi.fn(async () => true),
      renameFolder: vi.fn(async () => true),
    };
    const library = new headless.HeadlessLibrary({ browser });
    await db.putFolders([
      { id: "10", name: "Bar folder", parentId: null, addedAt: 1 },
      { id: "11", name: "Other", parentId: null, addedAt: 1 },
    ]);
    const synced = { ...headless.bookmarkForSave({ url: "https://synced.example/" }, new Map()), id: "42", sourceId: "chrome" };
    const local = headless.bookmarkForSave({ url: "https://local.example/" }, new Map());
    await db.putBookmarks([synced, local]);
    library.invalidate();

    await library.patch(["42", local.id], (row) => ({ ...row, folderId: "10", title: "Renamed" }), { kind: "move", summary: "t" });
    expect(browser.moveBookmark).toHaveBeenCalledTimes(1);
    expect(browser.moveBookmark).toHaveBeenCalledWith("42", "10");
    expect(browser.retitleBookmark).toHaveBeenCalledTimes(1);
    expect(browser.retitleBookmark).toHaveBeenCalledWith("42", "Renamed");

    await library.patch(["42"], (row) => ({ ...row, trashedAt: Date.now() }), { kind: "trash", summary: "t" });
    expect(browser.removeBookmark).toHaveBeenCalledTimes(1);
    expect(browser.removeBookmark).toHaveBeenCalledWith("42");

    await library.renameFolder("10", "Reading");
    expect(browser.renameFolder).toHaveBeenCalledWith("10", "Reading");
    const mine = await library.createFolder("Mine");
    await expect(library.moveFolder("10", mine.id)).rejects.toThrow(/browser folder/);
    browser.moveFolder.mockResolvedValueOnce(false);
    await expect(library.moveFolder("10", "11")).rejects.toThrow(/would not move/);
  });
});
