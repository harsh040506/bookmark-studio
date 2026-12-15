/**
 * The Windows app's host for the Claude connection (`claude-link.ts`).
 *
 * The app has no extension and no service worker, so the window itself dials the connector,
 * with a headless library of its own that writes to the same storage as the screen and tells
 * the screen what changed. It only dials while the window is open, which is when the library
 * is open anyway.
 */
import { APP_VERSION } from "./env";
import { loadSettings } from "./db";
import { ClaudeLink } from "./claude-link";
import { HeadlessLibrary } from "./headless";
import { loadModel } from "./meaning/model-files";
import { onDesktopLinkSettings, provideDesktopLinkStatus, readDesktopLinkSettings } from "./desktop-link-store";

const REDIAL_MS = 30_000;

/**
 * Starts the link: dials now, redials every 30 seconds, and re-pairs when the settings
 * change. Returns a function that hangs up and releases the headless library.
 */
export function startDesktopLink(): () => void {
  const library = new HeadlessLibrary({
    inPage: true,
    meaningModel: async () => ((await loadSettings()).meaningSearch ? loadModel({ download: false }) : null),
  });
  const link = new ClaudeLink({ readSettings: async () => readDesktopLinkSettings(), client: "desktop", version: APP_VERSION }, library);
  provideDesktopLinkStatus(() => link.status());
  const timer = setInterval(() => void link.review(), REDIAL_MS);
  const stopListening = onDesktopLinkSettings(() => void link.settingsChanged());
  void link.review();
  return () => {
    clearInterval(timer);
    stopListening();
    link.closeAll();
    library.dispose();
  };
}
