/**
 * Where this bundle is running.
 *
 * One build of the interface ships four ways (as a website, as the page inside the browser
 * extension, served by the optional local server, and inside the Windows app), and the main
 * thing that differs between them is which *backend* answers the network questions a
 * browser tab cannot answer for itself (reading another site's page, checking a link,
 * rendering a screenshot). That decision lives in `lib/runtime.ts`; this file answers only
 * what can be settled synchronously at load: which build this is, and in which browser.
 */
/** True on the extension's own pages, in Chrome or Firefox; false on the website. */
export const IS_EXTENSION: boolean =
  typeof chrome !== "undefined" &&
  typeof chrome.runtime !== "undefined" &&
  typeof chrome.runtime.id === "string" &&
  chrome.runtime.id.length > 0 &&
  typeof location !== "undefined" &&
  (location.protocol === "chrome-extension:" || location.protocol === "moz-extension:");

/**
 * The Windows app's window, which loads the library from a scheme of its own
 * (`desktop/main.ts`) and has the local server built in.
 */
export const IS_DESKTOP: boolean = typeof location !== "undefined" && location.protocol === "bookmark-studio:";

/**
 * The extension's hidden page that keeps background work going while no window is open
 * (see `lib/background-runner.ts`). Same app code, nothing drawn, only `chrome.runtime`.
 */
export const IS_BACKGROUND_RUNNER: boolean =
  IS_EXTENSION && typeof location !== "undefined" && new URLSearchParams(location.search).has("runner");

const USER_AGENT = typeof navigator !== "undefined" && typeof navigator.userAgent === "string" ? navigator.userAgent : "";

/** Firefox installs and names things differently: a different build, a different add-ons page. */
export const IS_FIREFOX: boolean = /\bFirefox\//.test(USER_AGENT);

/**
 * What to call the browser whose bookmarks are mirrored.
 *
 * "Chrome" everywhere would be wrong inside Firefox and Edge. Browsers that present
 * themselves as Chrome (Brave, Arc, Vivaldi) still read as Chrome, which is how their own
 * bookmark managers behave too.
 */
export const BROWSER_NAME: string = IS_FIREFOX
  ? "Firefox"
  : /\bEdg\//.test(USER_AGENT)
    ? "Edge"
    : /\bOPR\//.test(USER_AGENT)
      ? "Opera"
      : "Chrome";

/** The Chrome Web Store page for the companion extension, when one has been published. */
export const EXTENSION_STORE_URL: string = import.meta.env.VITE_EXTENSION_STORE_URL ?? "";

/** Where the source code lives — shown in Settings → About. */
export const REPOSITORY_URL: string =
  import.meta.env.VITE_REPOSITORY_URL ?? "https://github.com/harsh040506/bookmark-studio";

/** The app version, injected at build time from package.json. */
export const APP_VERSION: string = import.meta.env.VITE_APP_VERSION ?? "dev";
