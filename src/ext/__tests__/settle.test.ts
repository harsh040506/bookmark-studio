/** The service worker's fire-and-forget promises: none may fail unhandled. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { log } from "../../lib/log";
import { isWorkerRestart, settle } from "../settle";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => vi.restoreAllMocks());

describe("isWorkerRestart", () => {
  it("recognises Chrome's refusal while it replaces the worker", () => {
    expect(isWorkerRestart(new Error("No SW"))).toBe(true);
    expect(isWorkerRestart("No SW")).toBe(true);
  });

  it("leaves every other failure alone", () => {
    expect(isWorkerRestart(new Error("No tab with id: 4"))).toBe(false);
    expect(isWorkerRestart(new Error("No SW registered here"))).toBe(false);
    expect(isWorkerRestart(undefined)).toBe(false);
    expect(isWorkerRestart({ message: "No SW" })).toBe(false);
  });
});

describe("settle", () => {
  it("notes a refusal during a restart quietly", async () => {
    const info = vi.spyOn(log, "info").mockImplementation(() => undefined);
    const warn = vi.spyOn(log, "warn").mockImplementation(() => undefined);
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    settle(Promise.reject(new Error("No SW")), "open-app.failed");
    await flush();
    process.off("unhandledRejection", unhandled);
    expect(info).toHaveBeenCalledWith("open-app.failed", expect.any(Object));
    expect(warn).not.toHaveBeenCalled();
    expect(unhandled).not.toHaveBeenCalled();
  });

  it("logs any other failure as a warning, and handles it", async () => {
    vi.spyOn(log, "info").mockImplementation(() => undefined);
    const warn = vi.spyOn(log, "warn").mockImplementation(() => undefined);
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    const error = new Error("No tab with id: 4");
    settle(Promise.reject(error), "open-app.failed");
    await flush();
    process.off("unhandledRejection", unhandled);
    expect(warn).toHaveBeenCalledWith("open-app.failed", { error });
    expect(unhandled).not.toHaveBeenCalled();
  });

  it("stays out of the way when the promise succeeds", async () => {
    const warn = vi.spyOn(log, "warn").mockImplementation(() => undefined);
    settle(Promise.resolve(1), "open-app.failed");
    await flush();
    expect(warn).not.toHaveBeenCalled();
  });
});
