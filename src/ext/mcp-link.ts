/**
 * The extension's host for the Claude connection (`src/lib/claude-link.ts`).
 *
 * Chrome keeps a service worker alive while a WebSocket is busy, and the connector pings every
 * 20 seconds for that reason. An alarm every half minute re-dials when Claude has been started
 * since, or when the browser stopped the worker anyway (Firefox does that more readily).
 */
import { isPairingKey, LINK_SETTINGS_KEY, type LinkSettings, type LinkStatus } from "../../shared/mcp-protocol";
import { ClaudeLink } from "../lib/claude-link";
import type { HeadlessLibrary } from "../lib/headless";
import { settle } from "./settle";

const ALARM = "claude-link";

let link: ClaudeLink | null = null;

/**
 * The stored connection settings, or `null` when nothing valid is paired. Only a
 * well-formed pairing key counts, and both switches default to off.
 */
export async function readLinkSettings(): Promise<LinkSettings | null> {
  try {
    const stored = (await chrome.storage.local.get(LINK_SETTINGS_KEY))[LINK_SETTINGS_KEY] as Partial<LinkSettings> | undefined;
    if (!stored || !isPairingKey(stored.key)) return null;
    return { enabled: stored.enabled === true, key: stored.key, allowChanges: stored.allowChanges === true };
  } catch {
    return null;
  }
}

/** The connection's state for the extension's settings, even before the link has started. */
export async function linkStatus(): Promise<LinkStatus> {
  if (link) return link.status();
  return { enabled: (await readLinkSettings())?.enabled ?? false, connected: [], problem: null, lastCallAt: null };
}

async function keepAlarm(on: boolean): Promise<void> {
  if (on) await chrome.alarms?.create(ALARM, { periodInMinutes: 0.5 });
  else await chrome.alarms?.clear(ALARM);
}

/** Dials every port not already connected, or hangs up everything when switched off. */
export async function reviewLink(): Promise<void> {
  if (link) await keepAlarm(await link.review());
}

/** Registers the listeners. Must run at the top level of the worker so events wake it. */
export function installLink(headless: HeadlessLibrary): void {
  link = new ClaudeLink({ readSettings: readLinkSettings, client: "extension", version: chrome.runtime.getManifest().version }, headless);
  chrome.alarms?.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM) settle(reviewLink(), "claude.review-failed");
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !(LINK_SETTINGS_KEY in changes) || !link) return;
    settle(link.settingsChanged().then(keepAlarm), "claude.review-failed");
  });
  // A worker woken while the browser is still replacing it can have its first calls
  // refused; one more try a moment later reaches the worker that stays.
  settle(
    reviewLink().catch(() => new Promise((resolve) => setTimeout(resolve, 3_000)).then(reviewLink)),
    "claude.review-failed",
  );
}
