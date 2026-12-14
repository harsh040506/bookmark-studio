/**
 * The service worker's hands on the browser's own bookmarks, for headless changes to rows
 * and folders that came from there (see `BrowserMirror` in `lib/headless.ts`).
 *
 * `lib/chrome-bookmarks.ts` does the same for the app's windows, but it reads the build's
 * environment, which a service worker bundle doesn't have, so the few calls are repeated here.
 */
import type { BrowserMirror } from "../lib/headless";

const OTHER_IDS = new Set(["2", "unfiled_____"]);

/** "No folder" in the app is Other Bookmarks in the browser, whose id differs by browser. */
async function otherBookmarksId(): Promise<string> {
  const [root] = await chrome.bookmarks.getTree();
  return root?.children?.find((child) => OTHER_IDS.has(child.id))?.id ?? "2";
}

async function attempt(write: () => Promise<unknown>): Promise<boolean> {
  try {
    await write();
    return true;
  } catch {
    return false;
  }
}

/**
 * Mirrors headless edits into the browser's bookmarks. Each call reports whether the browser
 * accepted it instead of throwing, so the caller decides whether a refusal matters.
 */
export const browserMirror: BrowserMirror = {
  moveBookmark: async (id, folderId) =>
    attempt(async () => chrome.bookmarks.move(id, { parentId: folderId ?? (await otherBookmarksId()) })),
  retitleBookmark: (id, title) => attempt(() => chrome.bookmarks.update(id, { title })),
  removeBookmark: (id) => attempt(() => chrome.bookmarks.remove(id)),
  moveFolder: async (id, parentId) =>
    attempt(async () => chrome.bookmarks.move(id, { parentId: parentId ?? (await otherBookmarksId()) })),
  renameFolder: (id, name) => attempt(() => chrome.bookmarks.update(id, { title: name })),
};
