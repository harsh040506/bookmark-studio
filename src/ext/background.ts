/**
 * The extension's background service worker.
 *
 * It saves pages from the toolbar popup, the right-click menu and the keyboard shortcut
 * (`quick-save.ts`), captures a screenshot when the app asks for one, answers the website
 * bridge (`bridge-host.ts`) with guarded fetches, browser bookmarks and the extension's half
 * of the shared library, keeps the Claude connection (`mcp-link.ts`), and runs background
 * work in a hidden page when no window is open.
 *
 * ## Why a screenshot is a real tab, not a headless render
 *
 * There is no separate headless Chrome to launch, because there is no Node process here
 * at all — an extension is *inside* a browser already. So a capture opens an ordinary
 * popup window, points it at the page, lets it settle, and reads the pixels back with
 * `chrome.tabs.captureVisibleTab`. This also sidesteps the reason ~85% of sites
 * cannot be *framed* for a live preview (`X-Frame-Options`, `frame-ancestors`): those
 * headers govern embedding, not navigation, and a popup window navigates to the page
 * exactly as a normal tab would.
 *
 * ## Why the window is briefly visible, and how it stays out of the way
 *
 * Chrome refuses to create or capture a window that is not substantially within the
 * visible screen — a fully off-desktop position, the obvious way to hide it, is rejected
 * outright (`left`/`top` past the display errors instead of clamping), and
 * `captureVisibleTab` needs the window un-minimized to have any pixels to read. There is
 * no fully invisible way inside the extension platform to render a real page without a
 * window at all. What we *can* do: read the real screen size — via a one-line script
 * injected into the tab that asked for the capture, since there is no permission that
 * hands an extension display geometry for free — and position the popup at that screen's
 * bottom-right corner instead of Chrome's default centre, and pass `focused: false` so it
 * never steals keyboard input or jumps in front of whatever the user is doing. When the
 * screen size can't be read (the asking tab is gone, or the read fails) it falls back to
 * Chrome's default centred placement rather than risk the "not enough of the window is
 * on screen" error a bad guess would throw. It still exists as a real window for the
 * short time the page takes to settle — a corner-of-desktop flicker, not a popup stealing
 * the screen — then it closes itself.
 */
import { RUNNER_PATH, isRunnerUrl, isWorkReport, runnerAction } from "../lib/background-runner";
import { log } from "../lib/log";
import { assertPlausiblyPublic, BlockedUrlError } from "../lib/net-guard";
import {
  promptForPageAccess,
  announceLibraryChange,
  bridgeBookmarks,
  bridgeLibrary,
  bridgeFetch,
  injectIntoOpenTabs,
  installBookmarkForwarding,
  isApproved,
  isServedUrl,
  originOf,
  promptForApproval,
} from "./bridge-host";
import { browserMirror } from "./browser-mirror";
import { installLink, linkStatus } from "./mcp-link";
import { HeadlessLibrary } from "../lib/headless";
import { loadSettings } from "../lib/db";
import { loadModel } from "../lib/meaning/model-files";
import { answerPopup, installMenus, installQuickSave, type PopupRequest } from "./quick-save";
import { settle, isWorkerRestart } from "./settle";

// Chrome can refuse an extension call while it replaces this worker (see settle.ts). Calls
// made through `settle` already note it quietly; this catches one that slipped past, so it
// isn't listed as the extension's own fault. Every other unhandled rejection is still shown.
globalThis.addEventListener("unhandledrejection", (event: PromiseRejectionEvent) => {
  if (!isWorkerRestart(event.reason)) return;
  event.preventDefault();
  log.info("worker.restart-refused-a-call");
});

type DeviceName = "desktop" | "tablet" | "mobile";

const DEVICES: Record<DeviceName, { width: number; height: number }> = {
  desktop: { width: 1280, height: 800 },
  tablet: { width: 834, height: 1112 },
  mobile: { width: 414, height: 896 },
};

/* ------------------------------------------------------------- page access */

const ALL_PAGES = { origins: ["<all_urls>"] };

/**
 * Whether Chrome has granted access to other sites' pages.
 *
 * Optional, so the install prompt does not warn about every website.
 * Every request that needs it checks first and fails with a message the app can turn into
 * an "Allow" button, rather than a CORS error nobody can act on.
 */
async function hasPageAccess(): Promise<boolean> {
  try {
    return await chrome.permissions.contains(ALL_PAGES);
  } catch {
    return false;
  }
}

const NO_PAGE_ACCESS = "Bookmark Studio needs permission to read pages. Allow it once from the app.";

// Content scripts cannot see permission changes; a storage write wakes them to re-announce.
const notePageAccessChange = () => void chrome.storage.local.set({ pageAccessChangedAt: Date.now() }).catch(() => undefined);
chrome.permissions.onAdded.addListener(notePageAccessChange);
chrome.permissions.onRemoved.addListener(notePageAccessChange);

const NAVIGATION_TIMEOUT_MS = 20_000;
const SETTLE_DELAY_MS = 2_000;
const CAPTURE_BUDGET_MS = 45_000;
/**
 * Capture windows open at once. Each one is a real, if unfocused, OS window sitting in a
 * screen corner, so this is also a cap on how many of those corner-flicker windows could
 * ever be visible to the user at the same instant — kept at 5 for that reason as much as
 * for memory.
 */
const MAX_CONCURRENT_CAPTURES = 5;

let active = 0;
const waiting: (() => void)[] = [];

/**
 * A slot is handed straight to the next waiter, so the count never dips and lets a sixth
 * window in between. It is only released after the window is confirmed gone.
 */
function acquire(): Promise<void> {
  if (active < MAX_CONCURRENT_CAPTURES && !waiting.length) {
    active += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => waiting.push(resolve));
}

function release(): void {
  const next = waiting.shift();
  if (next) next();
  else active = Math.max(0, active - 1);
}

/**
 * Capture windows that are currently open, kept in session storage.
 *
 * Chrome can stop this service worker at any moment, and a worker that stops mid-capture
 * forgets the window it opened. The next time it starts it closes anything left over, so
 * an orphaned window can never accumulate or count against the five.
 */
const OPEN_WINDOWS_KEY = "capture-windows";

async function rememberWindow(id: number, open: boolean): Promise<void> {
  try {
    const stored = await chrome.storage.session.get(OPEN_WINDOWS_KEY);
    const ids = new Set<number>((stored[OPEN_WINDOWS_KEY] as number[] | undefined) ?? []);
    if (open) ids.add(id);
    else ids.delete(id);
    await chrome.storage.session.set({ [OPEN_WINDOWS_KEY]: [...ids] });
  } catch {
    // Session storage is a safety net, not a requirement for capturing.
  }
}

async function closeLeftoverWindows(): Promise<void> {
  try {
    const stored = await chrome.storage.session.get(OPEN_WINDOWS_KEY);
    const ids = (stored[OPEN_WINDOWS_KEY] as number[] | undefined) ?? [];
    await Promise.all(ids.map((id) => chrome.windows.remove(id).catch(() => undefined)));
    await chrome.storage.session.set({ [OPEN_WINDOWS_KEY]: [] });
  } catch {
    // Nothing to tidy.
  }
}

void closeLeftoverWindows();

/** How long to wait for a closing window before giving its slot back anyway. */
const CLOSE_GRACE_MS = 5_000;

class CaptureTimeout extends Error {}

function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new CaptureTimeout("Capture timed out")), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** Resolves when the tab finishes loading. The returned `cancel` removes the listeners. */
function waitForComplete(tabId: number): { done: Promise<void>; cancel: () => void } {
  let cleanup = () => undefined as void;
  const done = new Promise<void>((resolve, reject) => {
    const onUpdated = (id: number, changeInfo: chrome.tabs.TabChangeInfo) => {
      if (id !== tabId) return;
      if (changeInfo.status === "complete") {
        cleanup();
        resolve();
      }
    };
    const onRemoved = (id: number) => {
      if (id !== tabId) return;
      cleanup();
      reject(new Error("Tab closed before it finished loading"));
    };
    cleanup = () => {
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);
    };
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);
  });
  return { done, cancel: () => cleanup() };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Where to put a `width` × `height` popup so it sits in the bottom-right corner of the
 * screen the asking tab is actually on, or `undefined` to fall back to Chrome's default
 * centred placement.
 *
 * There is no extension API that hands over display geometry without a dedicated
 * permission this project doesn't otherwise need, so this reads it the way any web page
 * would — `screen.availWidth`/`availHeight` — via a one-line script injected into the tab
 * that requested the capture. That tab is always an extension page (see the
 * `ext-capture` listener below), so no host permission is needed to run it. Every
 * failure mode here — the tab closed, the script threw, the numbers came back nonsensical
 * — resolves to `undefined` rather than a guess, because handing `chrome.windows.create`
 * a bad position throws ("not enough of the window is on screen") instead of clamping it.
 */
async function screenCorner(
  tabId: number | undefined,
  width: number,
  height: number,
): Promise<{ left: number; top: number } | undefined> {
  if (tabId === undefined) return undefined;
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => ({ width: screen.availWidth, height: screen.availHeight }),
    });
    const size = injection?.result;
    if (!size || !(size.width > 0) || !(size.height > 0)) return undefined;
    return {
      left: Math.max(0, Math.round(size.width - width)),
      top: Math.max(0, Math.round(size.height - height)),
    };
  } catch {
    return undefined;
  }
}

interface CaptureOk {
  ok: true;
  dataUrl: string;
  capturedAt: number;
}
interface CaptureFail {
  ok: false;
  error: string;
  kind: "timeout" | "blocked" | "failed";
}

async function captureOnce(
  rawUrl: string,
  device: DeviceName,
  askingTabId: number | undefined,
): Promise<CaptureOk | CaptureFail> {
  try {
    assertPlausiblyPublic(rawUrl);
  } catch (error) {
    return {
      ok: false,
      error: error instanceof BlockedUrlError ? error.message : "Blocked URL",
      kind: "blocked",
    };
  }

  if (!(await hasPageAccess())) return { ok: false, error: NO_PAGE_ACCESS, kind: "blocked" };

  const viewport = DEVICES[device] ?? DEVICES.desktop;
  // Read before `acquire()`: this only touches the asking tab, not the capture window, so
  // there's no reason to make it wait behind other captures for a semaphore slot.
  const corner = await screenCorner(askingTabId, viewport.width, viewport.height);
  await acquire();

  /** The window being created, kept so it can be closed even if the deadline wins the race. */
  let creating: Promise<chrome.windows.Window> | undefined;
  let stopWaiting: (() => void) | undefined;
  try {
    const run = (async (): Promise<CaptureOk> => {
      const options: chrome.windows.CreateData = {
        url: rawUrl,
        type: "popup",
        width: viewport.width,
        height: viewport.height,
        focused: false,
        ...corner,
      };
      // Some browsers (older Firefox) reject `focused: false`; a focused window that closes
      // itself is better than no preview at all.
      creating = chrome.windows.create(options).catch(() => {
        const { focused: _focused, ...rest } = options;
        return chrome.windows.create(rest);
      });
      const win = await creating;
      if (win.id !== undefined) void rememberWindow(win.id, true);
      const tab = win.tabs?.[0];
      if (!win.id || !tab?.id) throw new Error("Could not open a capture window");

      if (tab.status !== "complete") {
        const loading = waitForComplete(tab.id);
        stopWaiting = loading.cancel;
        await withDeadline(loading.done, NAVIGATION_TIMEOUT_MS);
      }
      await delay(SETTLE_DELAY_MS);

      await chrome.scripting
        .insertCSS({
          target: { tabId: tab.id },
          css: `*, *::before, *::after {
            animation: none !important;
            transition: none !important;
            scroll-behavior: auto !important;
            caret-color: transparent !important;
          }`,
        })
        .catch(() => undefined);

      const dataUrl = await chrome.tabs.captureVisibleTab(win.id, { format: "jpeg", quality: 82 });
      return { ok: true, dataUrl, capturedAt: Date.now() };
    })();
    run.catch(() => undefined);

    return await withDeadline(run, CAPTURE_BUDGET_MS);
  } catch (error) {
    if (error instanceof CaptureTimeout) {
      return { ok: false, error: "That page took too long to render", kind: "timeout" };
    }
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not capture that page",
      kind: "failed",
    };
  } finally {
    stopWaiting?.();
    // The window must be gone before the slot goes to the next capture. If it was still
    // being created when the deadline fired, wait for it so it can be closed too.
    if (creating) {
      const pending = creating;
      await Promise.race([
        (async () => {
          const win = await pending.catch(() => undefined);
          if (win?.id === undefined) return;
          await chrome.windows.remove(win.id).catch(() => undefined);
          await rememberWindow(win.id, false);
        })(),
        delay(CLOSE_GRACE_MS),
      ]);
    }
    release();
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== "object" || sender.id !== chrome.runtime.id) return undefined;

  if (message.type === "ext-capture") {
    // From the extension's own page only; content scripts go through the bridge below.
    if (!sender.url?.startsWith(chrome.runtime.getURL(""))) return undefined;
    const { url, device } = message as { url: string; device: DeviceName };
    captureOnce(url, DEVICES[device] ? device : "desktop", sender.tab?.id)
      .catch((): CaptureFail => ({ ok: false, error: "Could not capture that page", kind: "failed" }))
      .then(sendResponse);
    return true; // keep the message channel open for the async response
  }

  if (isWorkReport(message)) {
    // From the extension's own pages (a window, or the hidden runner) only.
    if (!sender.url?.startsWith(chrome.runtime.getURL(""))) return undefined;
    void chrome.storage.local
      .set({ [WORK_KEY]: message.pending })
      .catch(() => undefined)
      .then(() => reviewRunner());
    return undefined;
  }

  if (message.type === "page-access") {
    // The hidden runner has no `chrome.permissions`, so it asks here.
    if (!sender.url?.startsWith(chrome.runtime.getURL(""))) return undefined;
    void hasPageAccess().then(sendResponse);
    return true;
  }

  if (message.type === "claude-status") {
    // Settings → Claude, in an extension window.
    if (!sender.url?.startsWith(chrome.runtime.getURL(""))) return undefined;
    settle(linkStatus().then(sendResponse), "claude.status-failed");
    return true;
  }

  if (message.type === "popup") {
    // The toolbar popup: an extension page, so it is trusted to save, never a site.
    if (!sender.url?.startsWith(chrome.runtime.getURL(""))) return undefined;
    answerPopup(quickSaveDeps, message.request as PopupRequest)
      .then((result) => sendResponse({ ok: true, result }))
      .catch((error: unknown) =>
        sendResponse({ ok: false, error: error instanceof Error ? error.message : "Request failed" }),
      );
    return true;
  }

  if (message.type === "library-changed") {
    // From the extension's own window only: its library changed.
    if (!sender.url?.startsWith(chrome.runtime.getURL(""))) return undefined;
    void announceLibraryChange().catch(() => undefined);
    return undefined;
  }

  if (message.type === "bridge-status") {
    if (!isServedUrl(sender.url)) {
      sendResponse({ served: false, approved: false });
      return undefined;
    }
    void Promise.all([isApproved(sender.url), hasPageAccess()])
      .catch(() => [false, false] as const)
      .then(([approved, pageAccess]) => sendResponse({ served: true, approved, pageAccess }));
    return true;
  }

  if (message.type === "bridge") {
    if (!isServedUrl(sender.url)) {
      sendResponse({ ok: false, error: "This site is not one Bookmark Studio serves" });
      return undefined;
    }
    const run = async (): Promise<unknown> => {
      const origin = originOf(sender.url);
      if (message.op === "request-access") {
        if (origin && !(await isApproved(sender.url))) await promptForApproval(origin);
        return true;
      }
      if (!(await isApproved(sender.url))) {
        throw new Error("This site hasn't been allowed to use the Bookmark Studio extension yet.");
      }
      if (message.op === "request-page-access") {
        if (!(await hasPageAccess())) await promptForPageAccess();
        return true;
      }
      switch (message.op) {
        case "fetch":
          if (!(await hasPageAccess())) throw new Error(NO_PAGE_ACCESS);
          return bridgeFetch(message.payload);
        case "capture": {
          const { url, device } = message.payload as { url: string; device: DeviceName };
          return captureOnce(url, DEVICES[device] ? device : "desktop", sender.tab?.id);
        }
        case "bookmarks":
          return bridgeBookmarks(message.payload);
        case "library-id":
        case "library-pull":
          return bridgeLibrary(message.op, message.payload);
        case "library-push": {
          const applied = (await bridgeLibrary(message.op, message.payload)) as { changed: number };
          // New rows from the website may need reading, even with no window open here.
          if (applied.changed) void noteWorkPending();
          return applied;
        }
        default:
          throw new Error(`Unknown request: ${String(message.op)}`);
      }
    };
    run()
      .then((result) => sendResponse({ ok: true, result }))
      .catch((error: unknown) =>
        sendResponse({ ok: false, error: error instanceof Error ? error.message : "Request failed" }),
      );
    return true;
  }
  return undefined;
});

installBookmarkForwarding();

/* --------------------------------------------------------------- opening the app */

async function openApp(): Promise<void> {
  const appUrl = chrome.runtime.getURL("index.html");
  const [existing] = await chrome.tabs.query({ url: appUrl });
  if (existing?.id) {
    await chrome.tabs.update(existing.id, { active: true });
    if (existing.windowId !== undefined) {
      await chrome.windows.update(existing.windowId, { focused: true });
    }
    return;
  }
  await chrome.tabs.create({ url: appUrl });
}

// The toolbar icon opens the save popup (`default_popup`); this only runs where a browser
// ignores the popup, so the icon still does something.
chrome.action.onClicked.addListener(() => settle(openApp(), "open-app.failed"));

/*
  Saving without opening the app: the popup, the right-click menu and the shortcuts. The
  library is written here, with the same stamps as any other write, and the background
  queue is woken to read the new page.
*/
const library = new HeadlessLibrary({
  browser: browserMirror,
  // Only a model the person already downloaded from Settings; the worker never fetches it.
  meaningModel: async () => ((await loadSettings()).meaningSearch ? loadModel({ download: false }) : null),
  afterWrite: ({ changed }) => {
    void announceLibraryChange().catch(() => undefined);
    if (changed.length) void noteWorkPending();
  },
});
const quickSaveDeps = { library, openApp };
installQuickSave(quickSaveDeps);
// The connection to Claude (Settings → Claude), off until the person switches it on.
installLink(library);

chrome.runtime.onInstalled.addListener((details) => {
  installMenus();
  settle(injectIntoOpenTabs(), "bridge.inject-failed");
  if (details.reason === "install") settle(openApp(), "open-app.failed");
  void reviewRunner();
});

/* ------------------------------------------- background work with no window open */

/*
  The queue runs in a page. With no Bookmark Studio window open (the last one closed, or
  the browser just started) a hidden page, an offscreen document running the same app
  code, carries on until the work is done. See lib/background-runner.ts for the rules.
*/
const WORK_KEY = "workPending";
const HEARTBEAT_ALARM = "background-work";
const APP_URL = chrome.runtime.getURL("index.html");

async function noteWorkPending(): Promise<void> {
  await chrome.storage.local.set({ [WORK_KEY]: true }).catch(() => undefined);
  await reviewRunner();
}

let reviewing: Promise<void> | null = null;
let reviewAgain = false;

/** Opens or closes the hidden runner to match the current facts. One review at a time. */
function reviewRunner(): Promise<void> {
  if (reviewing) {
    reviewAgain = true;
    return reviewing;
  }
  reviewing = (async () => {
    do {
      reviewAgain = false;
      try {
        await reviewOnce();
      } catch (error) {
        log.warn("background-runner.review-failed", { error });
      }
    } while (reviewAgain);
  })().finally(() => {
    reviewing = null;
  });
  return reviewing;
}

async function reviewOnce(): Promise<void> {
  // Firefox has neither offscreen documents nor `getContexts`; its work waits for a window.
  const offscreen = typeof chrome.offscreen?.createDocument === "function" && typeof chrome.runtime.getContexts === "function";
  if (!offscreen) return;
  const contexts = await chrome.runtime.getContexts({});
  const runnerOpen = contexts.some((context) => context.contextType === "OFFSCREEN_DOCUMENT");
  const appWindowOpen = contexts.some((context) => {
    const url = context.documentUrl ?? "";
    return context.contextType === "TAB" && url.startsWith(APP_URL) && !isRunnerUrl(new URL(url).search);
  });
  const stored = await chrome.storage.local.get(WORK_KEY).catch(() => ({}) as Record<string, unknown>);
  const action = runnerAction({ offscreen, workPending: stored[WORK_KEY] === true, appWindowOpen, runnerOpen });
  if (action === "start") {
    await chrome.offscreen.createDocument({
      url: RUNNER_PATH,
      reasons: ["DOM_PARSER" as chrome.offscreen.Reason],
      justification: "Reads the pages saved in the library to fill in their descriptions and check their links while no Bookmark Studio window is open.",
    });
  } else if (action === "close") {
    await chrome.offscreen.closeDocument();
  }
}

chrome.runtime.onStartup.addListener(() => void reviewRunner());
// A heartbeat, in case the runner stopped (the browser may also clear alarms on restart,
// so it is created again whenever the service worker starts).
void chrome.alarms
  ?.get(HEARTBEAT_ALARM)
  .then((alarm) => alarm ?? chrome.alarms.create(HEARTBEAT_ALARM, { periodInMinutes: 5 }))
  .catch(() => undefined);
chrome.alarms?.onAlarm.addListener((alarm) => {
  if (alarm.name === HEARTBEAT_ALARM) void reviewRunner();
});
// The last window closing hands the work to the runner straight away.
chrome.tabs.onRemoved.addListener(() => {
  setTimeout(() => void reviewRunner(), 500);
});
