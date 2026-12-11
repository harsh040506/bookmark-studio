/**
 * Site icons in the extension's own pages: from Chrome's icon store first, and from the
 * site itself only when the person has allowed the extension to read pages, so a library
 * of sites never fills the console with refused requests.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../env", async (original) => ({ ...(await original<typeof import("../env")>()), IS_EXTENSION: true }));

const GLOBE = new Uint8Array([1, 2, 3, 4]);
const ICON = new Uint8Array([9, 8, 7, 6, 5]);

function png(bytes: Uint8Array): Response {
  return new Response(bytes.slice(), { status: 200, headers: { "content-type": "image/png" } });
}

let siteRequests: string[];
let storeHas: Set<string>;

function install({ favicon, pageAccess }: { favicon: boolean; pageAccess: boolean }) {
  vi.stubGlobal("chrome", {
    runtime: {
      getURL: (path: string) => `chrome-extension://abc${path}`,
      getManifest: () => ({ permissions: favicon ? ["storage", "favicon"] : ["storage"] }),
    },
    permissions: { contains: vi.fn(async () => pageAccess) },
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const url = new URL(input);
      if (url.protocol === "chrome-extension:") {
        const page = url.searchParams.get("pageUrl") ?? "";
        return png(storeHas.has(new URL(page).host) ? ICON : GLOBE);
      }
      siteRequests.push(url.host);
      return png(ICON);
    }),
  );
}

async function load() {
  vi.resetModules();
  return (await import("../ext-net")).extFetchFavicon;
}

beforeEach(() => {
  siteRequests = [];
  storeHas = new Set();
});

afterEach(() => vi.unstubAllGlobals());

describe("extFetchFavicon in an extension page", () => {
  it("takes the icon Chrome already holds and asks the site nothing", async () => {
    install({ favicon: true, pageAccess: false });
    storeHas.add("example.com");
    const icon = await (await load())("example.com");
    expect(icon && new Uint8Array(await icon.arrayBuffer())).toEqual(ICON);
    expect(siteRequests).toEqual([]);
  });

  it("treats Chrome's plain globe as no icon, and asks the site nothing without page access", async () => {
    install({ favicon: true, pageAccess: false });
    expect(await (await load())("never-visited.example")).toBeNull();
    expect(siteRequests).toEqual([]);
  });

  it("asks the site itself when Chrome has nothing and page access is allowed", async () => {
    install({ favicon: true, pageAccess: true });
    const icon = await (await load())("never-visited.example");
    expect(icon).not.toBeNull();
    expect(siteRequests).toEqual(["never-visited.example"]);
  });

  it("without Chrome's icon store (Firefox), asks the site only with page access", async () => {
    install({ favicon: false, pageAccess: false });
    expect(await (await load())("example.com")).toBeNull();
    expect(siteRequests).toEqual([]);

    install({ favicon: false, pageAccess: true });
    expect(await (await load())("example.com")).not.toBeNull();
    expect(siteRequests).toEqual(["example.com"]);
  });

  it("refuses something that isn't a domain before asking anyone", async () => {
    install({ favicon: true, pageAccess: true });
    expect(await (await load())("not a domain")).toBeNull();
    expect(siteRequests).toEqual([]);
  });
});
