/**
 * Saving from anywhere in the browser: the toolbar popup, the right-click menu and the
 * keyboard shortcut. All three end here, in the service worker, so the library has one
 * writer outside the app's own windows (see `lib/headless.ts`).
 */
import type { Bookmark } from "../../shared/types";
import { HeadlessLibrary, parseTagText, tabsFolderName, type SaveInput } from "../lib/headless";
import { log } from "../lib/log";
import { settle } from "./settle";

/** Menu ids. Kept stable: Chrome keeps menus across restarts and matches them by id. */
export const MENU = {
  page: "bs-save-page",
  link: "bs-save-link",
  image: "bs-save-image",
  tabs: "bs-save-tabs",
  open: "bs-open-app",
} as const;

/** Keyboard commands, declared in `extension/manifest.json`. */
export const COMMAND = {
  savePage: "save-page",
  openApp: "open-app",
} as const;

/** What the toolbar popup needs to draw itself for the current tab. */
export interface PopupContext {
  url: string;
  title: string;
  /** Whether the tab's address is one Bookmark Studio can save at all. */
  savable: boolean;
  /** The saved row for this address, so the popup edits it instead of saving it twice. */
  existing: Pick<Bookmark, "id" | "title" | "tags" | "folderId" | "addedAt" | "note"> | null;
  folders: { id: string; path: string }[];
  /** The most used tags, for one-tap suggestions in the popup. */
  tags: string[];
  /** How many tabs in this window could be saved. */
  tabCount: number;
}

/** What quick save needs from the service worker, passed in so tests can stand it up. */
export interface QuickSaveDeps {
  library: HeadlessLibrary;
  openApp: () => Promise<void>;
}

const SAVABLE = /^(https?|ftp):\/\//i;

/*
  The toolbar badge is drawn by the browser and cannot read CSS variables, so these copy
  --success-text (dark theme), --accent and --danger from src/styles/tokens.css.
*/
const BADGE = { saved: "#0ca30c", already: "#2a78d6", failed: "#d03b3b" } as const;

/** Whether a tab or link address is one the library can hold: http, https or ftp. */
export function isSavableUrl(url: string | undefined): url is string {
  return typeof url === "string" && SAVABLE.test(url);
}

/** Text on the toolbar icon for a moment, so a save from a menu or a shortcut is seen. */
async function flash(tabId: number | undefined, text: string, color: string, title: string): Promise<void> {
  try {
    const target = tabId === undefined ? {} : { tabId };
    await chrome.action.setBadgeBackgroundColor({ color, ...target });
    await chrome.action.setBadgeText({ text, ...target });
    await chrome.action.setTitle({ title, ...target });
    setTimeout(() => {
      void chrome.action.setBadgeText({ text: "", ...target }).catch(() => undefined);
      void chrome.action.setTitle({ title: "Save to Bookmark Studio", ...target }).catch(() => undefined);
    }, 2500);
  } catch {
    // The badge is a courtesy; the save itself has already happened or failed.
  }
}

/**
 * Saves one page and says so on the toolbar badge, since a menu or shortcut save has no
 * window of its own. Failures are logged and flashed, never thrown.
 */
export async function saveWithFeedback(deps: QuickSaveDeps, input: SaveInput, tabId?: number): Promise<void> {
  try {
    const { bookmark, created } = await deps.library.save(input);
    if (created) await flash(tabId, "✓", BADGE.saved, `Saved “${bookmark.title}” to Bookmark Studio`);
    else await flash(tabId, "=", BADGE.already, "Already in Bookmark Studio");
  } catch (error) {
    log.warn("quick-save.failed", { error });
    await flash(tabId, "!", BADGE.failed, error instanceof Error ? error.message : "Could not save that");
  }
}

async function currentTab(): Promise<chrome.tabs.Tab | undefined> {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab;
}

async function windowTabs(windowId?: number): Promise<chrome.tabs.Tab[]> {
  const tabs = await chrome.tabs.query(windowId === undefined ? { lastFocusedWindow: true } : { windowId });
  return tabs.filter((tab) => isSavableUrl(tab.url));
}

/** Every savable tab in a window, into a new folder named for the moment. */
export async function saveAllTabs(
  deps: QuickSaveDeps,
  windowId?: number,
): Promise<{ folderId: string; folderName: string; saved: number; skipped: number }> {
  const tabs = await windowTabs(windowId);
  if (!tabs.length) throw new Error("No tabs in this window can be saved.");
  const folder = await deps.library.createFolder(tabsFolderName());
  const { saved, skipped } = await deps.library.saveMany(
    tabs.map((tab) => ({ url: tab.url as string, title: tab.title })),
    folder.id,
  );
  return { folderId: folder.id, folderName: folder.name, saved: saved.length, skipped };
}

/** Gathers the current tab, any saved row for it, the folders and the top tags for the popup. */
export async function popupContext(deps: QuickSaveDeps): Promise<PopupContext> {
  const tab = await currentTab();
  const url = tab?.url ?? "";
  const savable = isSavableUrl(url);
  const [existing, folders, tags, tabs] = await Promise.all([
    savable ? deps.library.findByUrl(url) : Promise.resolve(null),
    deps.library.folders(),
    deps.library.tags(),
    windowTabs(tab?.windowId),
  ]);
  return {
    url,
    title: tab?.title ?? "",
    savable,
    existing: existing
      ? {
          id: existing.id,
          title: existing.title,
          tags: existing.tags,
          folderId: existing.folderId,
          addedAt: existing.addedAt,
          note: existing.note,
        }
      : null,
    folders: folders.map((folder) => ({ id: folder.id, path: folder.path })),
    tags: tags.slice(0, 12).map((entry) => entry.tag),
    tabCount: tabs.length,
  };
}

/** What the popup may ask for. Anything else is refused. */
export type PopupRequest =
  | { op: "context" }
  | { op: "save"; url: string; title: string; folderId: string | null; tags: string; note: string }
  | { op: "update"; id: string; title: string; folderId: string | null; tags: string; note: string }
  | { op: "save-tabs" }
  | { op: "open-app" };

const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
const idOrNull = (value: unknown) => (typeof value === "string" && value ? value.slice(0, 200) : null);

/**
 * Answers one popup message. Every field is clipped and type-checked here, so a malformed
 * message cannot write an oversized or mistyped row.
 */
export async function answerPopup(deps: QuickSaveDeps, request: PopupRequest): Promise<unknown> {
  switch (request.op) {
    case "context":
      return popupContext(deps);
    case "save": {
      const result = await deps.library.save({
        url: text(request.url, 4096),
        title: text(request.title, 500),
        folderId: idOrNull(request.folderId),
        tags: parseTagText(text(request.tags, 2000)),
        note: text(request.note, 10_000),
      });
      return { id: result.bookmark.id, created: result.created };
    }
    case "update": {
      const folderId = idOrNull(request.folderId);
      if (folderId) {
        const folders = await deps.library.folders();
        if (!folders.some((folder) => folder.id === folderId)) throw new Error("That folder is no longer here.");
      }
      const tags = parseTagText(text(request.tags, 2000));
      const title = text(request.title, 500).trim();
      const note = text(request.note, 10_000).trim();
      const { updated } = await deps.library.patch(
        [text(request.id, 200)],
        (row) => ({
          ...row,
          title: title || row.title,
          editedAt: title && title !== row.title ? Date.now() : row.editedAt,
          folderId,
          tags,
          note: note || undefined,
        }),
        { kind: "edit", summary: "Edited a bookmark from the toolbar" },
      );
      if (!updated.length) throw new Error("That bookmark is no longer in the library.");
      return { id: updated[0].id };
    }
    case "save-tabs":
      return saveAllTabs(deps);
    case "open-app":
      await deps.openApp();
      return true;
    default:
      throw new Error("Unknown request");
  }
}

/** Builds the right-click menu. Called on install and update; Chrome keeps it after that. */
export function installMenus(): void {
  if (!chrome.contextMenus) return;
  chrome.contextMenus.removeAll(() => {
    const create = (properties: chrome.contextMenus.CreateProperties) =>
      chrome.contextMenus.create(properties, () => void chrome.runtime.lastError);
    create({ id: MENU.page, title: "Save page to Bookmark Studio", contexts: ["page", "frame", "selection"] });
    create({ id: MENU.link, title: "Save link to Bookmark Studio", contexts: ["link"] });
    create({ id: MENU.image, title: "Save image to Bookmark Studio", contexts: ["image"] });
    create({ id: MENU.tabs, title: "Save all tabs in this window", contexts: ["action"] });
    create({ id: MENU.open, title: "Open Bookmark Studio", contexts: ["action"] });
  });
}

/** Registers the listeners. Must run at the top level of the worker so events wake it. */
export function installQuickSave(deps: QuickSaveDeps): void {
  chrome.contextMenus?.onClicked.addListener((info, tab) => {
    const tabId = tab?.id;
    switch (info.menuItemId) {
      case MENU.page:
        if (isSavableUrl(info.pageUrl ?? tab?.url)) {
          void saveWithFeedback(deps, { url: (info.pageUrl ?? tab?.url) as string, title: tab?.title }, tabId);
        } else void flash(tabId, "!", BADGE.failed, "This page can't be saved");
        break;
      case MENU.link:
        if (isSavableUrl(info.linkUrl)) {
          // The link's own words, when Chrome hands them over, make a better title than the address.
          void saveWithFeedback(deps, { url: info.linkUrl, title: info.selectionText }, tabId);
        } else void flash(tabId, "!", BADGE.failed, "That link can't be saved");
        break;
      case MENU.image:
        if (isSavableUrl(info.srcUrl)) {
          const from = tab?.title ? `Image from ${tab.title}` : undefined;
          void saveWithFeedback(deps, { url: info.srcUrl, title: from, kind: "image", imageUrl: info.srcUrl }, tabId);
        } else void flash(tabId, "!", BADGE.failed, "Only images with a web address can be saved");
        break;
      case MENU.tabs:
        void saveAllTabs(deps, tab?.windowId).then(
          (result) => flash(tabId, String(result.saved), BADGE.saved, `Saved ${result.saved} tabs to “${result.folderName}”`),
          (error: unknown) => flash(tabId, "!", BADGE.failed, error instanceof Error ? error.message : "Could not save the tabs"),
        );
        break;
      case MENU.open:
        settle(deps.openApp(), "open-app.failed");
        break;
    }
  });

  chrome.commands?.onCommand.addListener((command, tab) => {
    if (command === COMMAND.openApp) {
      settle(deps.openApp(), "open-app.failed");
      return;
    }
    if (command !== COMMAND.savePage) return;
    void (async () => {
      const target = tab ?? (await currentTab());
      if (!isSavableUrl(target?.url)) {
        await flash(target?.id, "!", BADGE.failed, "This page can't be saved");
        return;
      }
      await saveWithFeedback(deps, { url: target.url, title: target.title }, target.id);
    })().catch((error: unknown) => log.warn("quick-save.failed", { error }));
  });
}
