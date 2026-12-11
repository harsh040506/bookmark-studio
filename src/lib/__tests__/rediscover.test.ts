/**
 * Rediscover: bookmarks saved long enough ago to have been forgotten, that were never
 * opened. Its count in the sidebar and its list have to agree, or the badge lies.
 */
import { describe, expect, it } from "vitest";
import type { Bookmark } from "../../../shared/types";
import { buildLibraryIndex, countFacets, REDISCOVER_AFTER, select } from "../engine";
import { buildIndex } from "../library";
import { parseQuery } from "../query";

const now = Date.now();

function row(id: string, extra: Partial<Bookmark> = {}): Bookmark {
  return {
    id,
    url: `https://${id}.example/`,
    title: id,
    description: "",
    domain: `${id}.example`,
    category: "Other",
    tags: [],
    folderId: null,
    boardIds: [],
    addedAt: now - REDISCOVER_AFTER - 1_000,
    visitCount: 0,
    health: { status: "unchecked" },
    preview: { method: "card" },
    ...extra,
  };
}

describe("Rediscover", () => {
  const rows = [
    row("forgotten"),
    row("opened", { visitCount: 3 }),
    row("fresh", { addedAt: now - 1_000 }),
    row("archived", { archived: true }),
    row("trashed", { trashedAt: now }),
  ];
  const paths = new Map<string, string>();
  const index = buildLibraryIndex(rows, paths);

  it("shows only old bookmarks that were never opened", () => {
    const { positions } = select(index, [], buildIndex(rows, paths), { query: parseQuery(""), scope: "rediscover", sort: "recent" });
    expect(Array.from(positions, (position) => rows[position].id)).toEqual(["forgotten"]);
  });

  it("counts the same rows it shows", () => {
    expect(countFacets(index).rediscover).toBe(1);
  });
});
