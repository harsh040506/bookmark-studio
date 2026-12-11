import { describe, expect, it, vi } from "vitest";
import { MeaningStore } from "../meaning-store";
import { modelFromFiles } from "../model-files";
import { modelBytes, tokenizerBytes } from "./fixture";

const model = modelFromFiles(tokenizerBytes(), modelBytes());

describe("MeaningStore", () => {
  it("goes from off to ready and answers searches", async () => {
    const store = new MeaningStore(vi.fn(async () => model), async () => true);
    expect(store.scores("cheap flights")).toBeNull();
    store.update([
      { id: "air", text: "budget airline" },
      { id: "food", text: "pasta recipe" },
    ]);
    await store.start();
    await vi.waitFor(() => expect(store.getStatus().phase).toBe("ready"));
    expect(store.getStatus().indexed).toBe(2);
    expect([...store.scores("cheap flights")!.keys()][0]).toBe("air");
  });

  it("says it is downloading when the model isn't here yet, with progress", async () => {
    let report: ((fraction: number) => void) | undefined;
    let finish: (value: typeof model) => void = () => undefined;
    const load = vi.fn(
      (options: { onProgress?: (fraction: number) => void }) =>
        new Promise<typeof model>((resolve) => {
          report = options.onProgress;
          finish = resolve;
        }),
    );
    const store = new MeaningStore(load as never, async () => false);
    const started = store.start();
    await vi.waitFor(() => expect(store.getStatus().phase).toBe("downloading"));
    report?.(0.5);
    expect(store.getStatus().progress).toBe(0.5);
    finish(model);
    await started;
    expect(store.getStatus().phase).toBe("ready");
  });

  it("reports a failure and can try again", async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error("no connection")).mockResolvedValue(model);
    const store = new MeaningStore(load, async () => false);
    await store.start();
    expect(store.getStatus()).toMatchObject({ phase: "failed", error: "no connection" });
    await store.start();
    expect(store.getStatus().phase).toBe("ready");
  });

  it("forgets everything when switched off, even mid-load", async () => {
    let finish: (value: typeof model) => void = () => undefined;
    const store = new MeaningStore(
      (() => new Promise((resolve) => (finish = resolve))) as never,
      async () => true,
    );
    const started = store.start();
    await vi.waitFor(() => expect(store.getStatus().phase).toBe("loading"));
    store.stop();
    finish(model);
    await started;
    expect(store.getStatus().phase).toBe("off");
    expect(store.scores("cheap")).toBeNull();
  });

  it("re-embeds as the library changes", async () => {
    const store = new MeaningStore(async () => model, async () => true);
    await store.start();
    store.update([{ id: "a", text: "pasta" }]);
    await vi.waitFor(() => expect(store.getStatus().indexed).toBe(1));
    const before = store.getStatus().version;
    store.update([
      { id: "a", text: "pasta" },
      { id: "b", text: "cheap flights" },
    ]);
    await vi.waitFor(() => expect(store.getStatus().indexed).toBe(2));
    expect(store.getStatus().version).toBeGreaterThan(before);
  });
});
