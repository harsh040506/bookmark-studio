import { describe, expect, it, vi } from "vitest";
import { desktopInfo, onDesktopLinkSettings, readDesktopLinkSettings, writeDesktopLinkSettings } from "../desktop-link-store";

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => void values.delete(key),
    setItem: (key, value) => void values.set(key, String(value)),
  };
}

describe("the Windows app's Claude settings", () => {
  it("are kept and read back, and a change is announced", () => {
    const storage = memoryStorage();
    expect(readDesktopLinkSettings(storage)).toBeNull();
    const heard = vi.fn();
    const stop = onDesktopLinkSettings(heard);
    writeDesktopLinkSettings({ enabled: true, key: "b".repeat(64), allowChanges: false }, storage);
    stop();
    expect(readDesktopLinkSettings(storage)).toEqual({ enabled: true, key: "b".repeat(64), allowChanges: false });
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("ignore a damaged or keyless entry", () => {
    const storage = memoryStorage();
    storage.setItem("bookmark-studio:claude-link", "{not json");
    expect(readDesktopLinkSettings(storage)).toBeNull();
    storage.setItem("bookmark-studio:claude-link", JSON.stringify({ enabled: true, key: "short" }));
    expect(readDesktopLinkSettings(storage)).toBeNull();
  });

  it("are only offered inside the Windows app", () => {
    expect(desktopInfo()).toBeNull();
  });
});
