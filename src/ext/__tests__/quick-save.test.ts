/** The save panel's requests, answered by the service worker against a real (fake) database. */
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";

type QuickSave = typeof import("../quick-save");
type Headless = typeof import("../../lib/headless");

let quickSave: QuickSave;
let headless: Headless;

beforeEach(async () => {
  vi.resetModules();
  globalThis.indexedDB = new IDBFactory();
  headless = await import("../../lib/headless");
  quickSave = await import("../quick-save");
});

function deps() {
  return { library: new headless.HeadlessLibrary(), openApp: vi.fn(async () => undefined) };
}

describe("isSavableUrl", () => {
  it("takes web addresses only", () => {
    expect(quickSave.isSavableUrl("https://example.com")).toBe(true);
    expect(quickSave.isSavableUrl("chrome://extensions")).toBe(false);
    expect(quickSave.isSavableUrl("about:blank")).toBe(false);
    expect(quickSave.isSavableUrl(undefined)).toBe(false);
  });
});

describe("answerPopup", () => {
  it("saves, then updates the same bookmark instead of saving it twice", async () => {
    const d = deps();
    const folder = await d.library.createFolder("Reading");
    const saved = (await quickSave.answerPopup(d, {
      op: "save",
      url: "https://example.com/article",
      title: "Article",
      folderId: null,
      tags: "longread, design",
      note: "",
    })) as { id: string; created: boolean };
    expect(saved.created).toBe(true);

    await quickSave.answerPopup(d, {
      op: "update",
      id: saved.id,
      title: "",
      folderId: folder.id,
      tags: "design",
      note: "for Friday",
    });
    const row = await d.library.get(saved.id);
    expect(row?.title).toBe("Article");
    expect(row?.folderId).toBe(folder.id);
    expect(row?.tags).toEqual(["design"]);
    expect(row?.note).toBe("for Friday");

    const again = (await quickSave.answerPopup(d, {
      op: "save",
      url: "https://example.com/article",
      title: "",
      folderId: null,
      tags: "",
      note: "",
    })) as { created: boolean };
    expect(again.created).toBe(false);
  });

  it("refuses a folder that has gone and a bookmark that has gone", async () => {
    const d = deps();
    await expect(
      quickSave.answerPopup(d, { op: "update", id: "bmk_gone", title: "", folderId: null, tags: "", note: "" }),
    ).rejects.toThrow(/no longer/);
    await expect(
      quickSave.answerPopup(d, { op: "update", id: "bmk_gone", title: "", folderId: "fld_gone", tags: "", note: "" }),
    ).rejects.toThrow(/folder/);
  });

  it("opens the library", async () => {
    const d = deps();
    await quickSave.answerPopup(d, { op: "open-app" });
    expect(d.openApp).toHaveBeenCalledOnce();
  });
});
