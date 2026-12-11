import { describe, expect, it, vi } from "vitest";
import { APP_ORIGIN, DESKTOP_CSP, isAppUrl, isWebUrl, permissionAllowed, proxyRequest, withPageHeaders } from "../routing";

describe("the Windows app's window", () => {
  it("only shows its own pages and sends web links to the browser", () => {
    expect(isAppUrl(`${APP_ORIGIN}/`)).toBe(true);
    expect(isAppUrl(`${APP_ORIGIN}/about`)).toBe(true);
    expect(isAppUrl("bookmark-studio://application/")).toBe(false);
    expect(isAppUrl("https://example.com/")).toBe(false);
    expect(isWebUrl("https://example.com/a")).toBe(true);
    expect(isWebUrl("mailto:someone@example.com")).toBe(true);
    expect(isWebUrl("file:///C:/Windows/system32")).toBe(false);
    expect(isWebUrl("javascript:alert(1)")).toBe(false);
    expect(isWebUrl("not a url")).toBe(false);
  });

  it("allows the clipboard and keeping storage, and nothing else", () => {
    expect(permissionAllowed("clipboard-read")).toBe(true);
    expect(permissionAllowed("clipboard-sanitized-write")).toBe(true);
    expect(permissionAllowed("persistent-storage")).toBe(true);
    for (const other of ["media", "geolocation", "notifications", "openExternal", "midi"]) expect(permissionAllowed(other)).toBe(false);
  });
});

describe("requests from the window to the built-in server", () => {
  it("go to 127.0.0.1 without the app's Origin, body and query kept", async () => {
    const send = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response("ok"));
    const request = new Request(`${APP_ORIGIN}/api/fetch?x=1`, {
      method: "POST",
      headers: { origin: APP_ORIGIN, "content-type": "application/json", "sec-fetch-site": "same-origin" },
      body: JSON.stringify({ url: "https://example.com" }),
    });
    const response = await proxyRequest(request, 4321, send as typeof fetch);
    expect(await response.text()).toBe("ok");
    const [url, init] = send.mock.calls[0];
    expect(url).toBe("http://127.0.0.1:4321/api/fetch?x=1");
    const headers = new Headers(init?.headers);
    expect(headers.get("origin")).toBeNull();
    expect(headers.get("sec-fetch-site")).toBeNull();
    expect(headers.get("content-type")).toBe("application/json");
    expect(new TextDecoder().decode(init?.body as ArrayBuffer)).toBe('{"url":"https://example.com"}');
    expect(init?.redirect).toBe("manual");
  });

  it("refuse any other host on the scheme", async () => {
    const send = vi.fn();
    const response = await proxyRequest(new Request("bookmark-studio://elsewhere/api/ping"), 4321, send as unknown as typeof fetch);
    expect(response.status).toBe(404);
    expect(send).not.toHaveBeenCalled();
  });

  it("say plainly when the server has stopped", async () => {
    const response = await proxyRequest(new Request(`${APP_ORIGIN}/api/ping`), 4321, (async () => {
      throw new Error("ECONNREFUSED");
    }) as typeof fetch);
    expect(response.status).toBe(502);
    expect(await response.text()).toMatch(/Restart Bookmark Studio/);
  });

  it("give pages the security policy, and leave other files alone", async () => {
    const page = withPageHeaders(new Response("<html></html>", { headers: { "content-type": "text/html; charset=utf-8" } }));
    expect(page.headers.get("content-security-policy")).toBe(DESKTOP_CSP);
    expect(await page.text()).toBe("<html></html>");
    const script = withPageHeaders(new Response("1", { headers: { "content-type": "text/javascript" } }));
    expect(script.headers.get("content-security-policy")).toBeNull();
    expect(DESKTOP_CSP).toContain("script-src 'self'");
    expect(DESKTOP_CSP).not.toContain("unsafe-eval");
  });
});
