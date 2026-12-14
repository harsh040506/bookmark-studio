/**
 * The Windows app's Claude switch and pairing key, and the link's latest status.
 *
 * Kept apart from `desktop-link.ts`, which brings the whole headless library with it, so
 * Settings → Claude can read and change these without loading that.
 */
import { isPairingKey, type LinkSettings, type LinkStatus } from "../../shared/mcp-protocol";
import { IS_DESKTOP } from "./env";

const STORAGE_KEY = "bookmark-studio:claude-link";
const CHANGED = "bookmark-studio:claude-link-changed";
// Settings → Claude and the link share the one window, so a plain event target is enough.
const events = new EventTarget();

/** What the Windows app's preload script shares with the page (`desktop/preload.ts`). */
export interface DesktopInfo {
  connectorPath: string;
  exePath: string;
  platform: string;
}

/** The preload script's paths, or null outside the Windows app or if they are missing. */
export function desktopInfo(): DesktopInfo | null {
  if (!IS_DESKTOP) return null;
  const info = (globalThis as { bookmarkStudioDesktop?: Partial<DesktopInfo> }).bookmarkStudioDesktop;
  return info && typeof info.connectorPath === "string" && typeof info.exePath === "string"
    ? { connectorPath: info.connectorPath, exePath: info.exePath, platform: String(info.platform ?? "") }
    : null;
}

/** The stored switch and key, or null when nothing valid is stored (no key, bad JSON). */
export function readDesktopLinkSettings(storage: Storage | undefined = globalThis.localStorage): LinkSettings | null {
  try {
    const stored = JSON.parse(storage?.getItem(STORAGE_KEY) ?? "null") as Partial<LinkSettings> | null;
    if (!stored || !isPairingKey(stored.key)) return null;
    return { enabled: stored.enabled === true, key: stored.key, allowChanges: stored.allowChanges === true };
  } catch {
    return null;
  }
}

/** Stores the switch and key and tells the running link, which re-pairs with them. */
export function writeDesktopLinkSettings(settings: LinkSettings, storage: Storage | undefined = globalThis.localStorage): void {
  storage?.setItem(STORAGE_KEY, JSON.stringify(settings));
  events.dispatchEvent(new Event(CHANGED));
}

/** Calls `listener` after every `writeDesktopLinkSettings`; returns the unsubscribe function. */
export function onDesktopLinkSettings(listener: () => void): () => void {
  events.addEventListener(CHANGED, listener);
  return () => events.removeEventListener(CHANGED, listener);
}

let statusSource: (() => Promise<LinkStatus>) | null = null;

/** Set by `desktop-link.ts` once the link is running. */
export function provideDesktopLinkStatus(source: () => Promise<LinkStatus>): void {
  statusSource = source;
}

/** The running link's status, or undefined before `desktop-link.ts` has started it. */
export async function desktopLinkStatus(): Promise<LinkStatus | undefined> {
  return statusSource ? statusSource() : undefined;
}
