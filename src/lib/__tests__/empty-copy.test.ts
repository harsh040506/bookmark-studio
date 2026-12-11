import { describe, expect, it } from "vitest";
import { emptyCopy } from "../empty-copy";

describe("what an empty page says", () => {
  it("blames the format, not the place, when a format hides everything", () => {
    const copy = emptyCopy({ kind: "scope", scope: "all" }, "videos", false);
    expect(copy.title).toBe("No videos here");
    expect(copy.description).toBe("Nothing here is a video.");
    expect(copy.description).not.toMatch(/Move some in/);
    expect(copy.action).toBe("everything");
  });

  it("names the filters too when both are on", () => {
    const copy = emptyCopy({ kind: "folder", id: "f1" }, "images", true);
    expect(copy.title).toBe("No images here");
    expect(copy.description).toMatch(/with these filters on/);
    expect(copy.action).toBe("everything");
  });

  it("offers to clear quick filters that hide everything", () => {
    const copy = emptyCopy({ kind: "scope", scope: "all" }, "all", true);
    expect(copy.title).toBe("Nothing matches these filters");
    expect(copy.action).toBe("everything");
  });

  it("explains how a built-in view fills, instead of asking to move bookmarks into it", () => {
    for (const scope of ["favorites", "archived", "untagged", "rediscover", "cleanup"] as const) {
      const copy = emptyCopy({ kind: "scope", scope }, "all", false);
      expect(copy.description, scope).not.toMatch(/Move some in/);
      expect(copy.action, scope).toBe("none");
    }
    expect(emptyCopy({ kind: "scope", scope: "favorites" }, "all", false).title).toBe("No favourites yet");
    expect(emptyCopy({ kind: "scope", scope: "recent" }, "all", false).action).toBe("add");
  });

  it("asks to fill an empty folder or board", () => {
    for (const route of [{ kind: "folder", id: "f1" }, { kind: "board", id: "b1" }, { kind: "scope", scope: "all" }] as const) {
      const copy = emptyCopy(route, "all", false);
      expect(copy.description).toMatch(/Move some in/);
      expect(copy.action).toBe("add");
    }
  });

  it("offers nothing on a view that only shows what matches it", () => {
    const copy = emptyCopy({ kind: "tag", tag: "essay" }, "all", false);
    expect(copy.title).toBe("Nothing here yet");
    expect(copy.action).toBe("none");
  });
});
