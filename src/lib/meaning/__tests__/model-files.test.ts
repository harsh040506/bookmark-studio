import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetModel, loadModel, MEANING_MODEL, MODEL_CACHE, modelIsStored, ModelDownloadError, resetLoadedModel } from "../model-files";
import { modelBytes, tokenizerBytes } from "./fixture";

/** Just enough of the Cache Storage API. */
function fakeCaches() {
  const stores = new Map<string, Map<string, ArrayBuffer>>();
  return {
    stores,
    async open(name: string) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name)!;
      return {
        async match(url: string) {
          const bytes = store.get(url);
          return bytes ? new Response(bytes.slice(0)) : undefined;
        },
        async put(url: string, response: Response) {
          store.set(url, await response.arrayBuffer());
        },
      };
    },
    async delete(name: string) {
      return stores.delete(name);
    },
  };
}

function fakeFetch(fail = false) {
  return vi.fn(async (url: string, _init?: RequestInit) => {
    if (fail) throw new TypeError("offline");
    const bytes = url === MEANING_MODEL.tokenizerUrl ? tokenizerBytes() : modelBytes();
    return new Response(bytes, { headers: { "content-length": String(bytes.byteLength) } });
  });
}

let storage: ReturnType<typeof fakeCaches>;

beforeEach(() => {
  resetLoadedModel();
  storage = fakeCaches();
  vi.stubGlobal("caches", storage);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the meaning model files", () => {
  it("doesn't download unless asked to", async () => {
    const fetch = fakeFetch();
    vi.stubGlobal("fetch", fetch);
    expect(await loadModel({ download: false })).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("downloads once with progress, keeps the files, and loads them offline after", async () => {
    const fetch = fakeFetch();
    vi.stubGlobal("fetch", fetch);
    const progress: number[] = [];
    const model = await loadModel({ download: true, onProgress: (fraction) => progress.push(fraction) });
    expect(model?.embed("cheap flights")).not.toBeNull();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(progress.at(-1)).toBeCloseTo(1);
    expect(await modelIsStored()).toBe(true);
    // No credentials or referrer go with the request.
    expect(fetch.mock.calls[0][1]).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer" });

    resetLoadedModel();
    vi.stubGlobal("fetch", fakeFetch(true));
    expect(await loadModel({ download: false })).not.toBeNull();
  });

  it("explains a failed download and keeps nothing", async () => {
    vi.stubGlobal("fetch", fakeFetch(true));
    await expect(loadModel({ download: true })).rejects.toBeInstanceOf(ModelDownloadError);
    expect(await modelIsStored()).toBe(false);
  });

  it("does not keep a file it couldn't read", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html>not a model</html>")),
    );
    await expect(loadModel({ download: true })).rejects.toThrow();
    expect(storage.stores.get(MODEL_CACHE)?.size ?? 0).toBe(0);
  });

  it("removes the model when asked", async () => {
    vi.stubGlobal("fetch", fakeFetch());
    await loadModel({ download: true });
    await forgetModel();
    expect(await modelIsStored()).toBe(false);
    vi.stubGlobal("fetch", fakeFetch(true));
    expect(await loadModel({ download: false })).toBeNull();
  });
});
