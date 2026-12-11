import { describe, expect, it } from "vitest";
import type { Bookmark } from "../../../shared/types";
import { buildMarkdownExport } from "../markdown-export";

function bookmark(overrides: Partial<Bookmark>): Bookmark {
  return {
    id: overrides.url ?? "id",
    url: "https://example.com/",
    title: "Example",
    domain: "example.com",
    description: "",
    category: "Other",
    tags: [],
    folderId: null,
    boardIds: [],
    addedAt: Date.UTC(2025, 0, 2),
    visitCount: 0,
    health: { status: "unknown" },
    preview: { status: "none" },
    ...overrides,
  } as Bookmark;
}

const folders = new Map([["f1", "Work / Research"], ["f2", "Cooking"]]);
const folderPath = (id: string) => folders.get(id);
const now = Date.UTC(2026, 11, 11);

describe("Markdown export", () => {
  const list = [
    bookmark({ url: "https://a.example/x (1)", title: "A [draft]", folderId: "f1", description: "First\nline", tags: ["deep work"] }),
    bookmark({ url: "https://b.example/", title: "Bread", folderId: "f2" }),
    bookmark({ url: "note:1", title: "A thought" }),
  ];

  it("groups by folder, escapes link text and keeps tags", () => {
    const { text, included } = buildMarkdownExport(list, { kind: "markdown", folderPath, now });
    expect(included).toBe(3);
    expect(text).toContain("Exported from Bookmark Studio on 2026-12-11.");
    expect(text.indexOf("## Cooking")).toBeLessThan(text.indexOf("## Work / Research"));
    expect(text.indexOf("## Work / Research")).toBeLessThan(text.indexOf("## Not in a folder"));
    expect(text).toContain("- [A \\[draft\\]](https://a.example/x%20%281%29) — First line #deep-work");
    expect(text).toContain("- A thought");
  });

  it("adds notes and summaries to the context pack", () => {
    const { text } = buildMarkdownExport(
      [bookmark({ note: "Read before the offsite", summary: "How teams plan", favorite: true })],
      { kind: "context", folderPath, now },
    );
    expect(text).toContain("Use it to answer questions about what I have saved.");
    expect(text).toContain("  - Saved: 2025-01-02");
    expect(text).toContain("  - About: How teams plan");
    expect(text).toContain("  - My note: Read before the offsite");
    expect(text).toContain("  - Favorite: yes");
  });

  it("stops the context pack at its limit and says how much it holds", () => {
    const many = Array.from({ length: 50 }, (_, index) => bookmark({ url: `https://e.example/${index}`, title: `Page ${index}` }));
    const { text, included } = buildMarkdownExport(many, { kind: "context", folderPath, now, limit: 1_000 });
    expect(included).toBeGreaterThan(0);
    expect(included).toBeLessThan(50);
    expect(text).toContain(`This pack holds ${included} of 50 bookmarks`);
  });
});
