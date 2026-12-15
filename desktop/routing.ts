/**
 * The pieces of the Windows app's request handling that don't need Electron, kept apart so
 * the tests can reach them.
 */
/** The app's own URL scheme, so the page keeps one origin and one IndexedDB across launches. */
export const APP_SCHEME = "bookmark-studio";
/** The origin the window loads and the only one allowed to call the app's IPC handlers. */
export const APP_ORIGIN = `${APP_SCHEME}://app`;

/** True for the app's own pages, which stay in the window rather than opening a browser. */
export const isAppUrl = (url: string): boolean => url === APP_ORIGIN || url.startsWith(`${APP_ORIGIN}/`);

/**
 * True for links that may be handed to the system browser or mail client. Anything else,
 * `file:` and custom schemes included, is never passed to `shell.openExternal`.
 */
export function isWebUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === "https:" || protocol === "http:" || protocol === "mailto:";
  } catch {
    return false;
  }
}

/**
 * The page reads and writes the clipboard (copy link, paste a URL to save) and asks to keep its
 * storage. Everything else a page can ask for, camera, location, notifications and the rest,
 * the library has no use for.
 */
const ALLOWED_PERMISSIONS = new Set(["clipboard-read", "clipboard-sanitized-write", "persistent-storage"]);
/** Answers Electron's permission checks from the short list above. */
export const permissionAllowed = (permission: string): boolean => ALLOWED_PERMISSIONS.has(permission);

/**
 * Hands a request for `bookmark-studio://app/...` to the server on 127.0.0.1.
 *
 * The server refuses an `Origin` that isn't its own address, which is how it keeps web pages
 * from using it. Requests from the app's own window carry `bookmark-studio://app`, so that
 * header is dropped here; nothing but the window can send requests through this scheme.
 */
export async function proxyRequest(request: Request, port: number, send: typeof fetch = fetch): Promise<Response> {
  const url = new URL(request.url);
  if (url.host !== "app") return new Response("Not found", { status: 404 });
  const headers = new Headers(request.headers);
  for (const name of ["origin", "host", "referer", "sec-fetch-site"]) headers.delete(name);
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const init: RequestInit & { duplex?: "half" } = {
    method: request.method,
    headers,
    redirect: "manual",
    body: hasBody ? await request.arrayBuffer() : undefined,
  };
  try {
    return await send(`http://127.0.0.1:${port}${url.pathname}${url.search}`, init);
  } catch {
    return new Response("The library's server stopped. Restart Bookmark Studio.", { status: 502 });
  }
}

/**
 * The page's content security policy. The hosted website gets its policy from `vercel.json`,
 * which the local server doesn't read, so the window sets the same one here, plus the Claude
 * connector's three ports on 127.0.0.1 that the window dials when Claude is switched on.
 */
export const DESKTOP_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  "connect-src 'self' data: blob: https://huggingface.co https://*.huggingface.co https://*.hf.co ws://127.0.0.1:41575 ws://127.0.0.1:41576 ws://127.0.0.1:41577",
  "worker-src 'self' blob:",
  "frame-src blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/** Adds {@link DESKTOP_CSP} to HTML responses; everything else passes through unchanged. */
export function withPageHeaders(response: Response): Response {
  if (!(response.headers.get("content-type") ?? "").includes("text/html")) return response;
  const headers = new Headers(response.headers);
  headers.set("content-security-policy", DESKTOP_CSP);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
