/**
 * Meaning scores blended into the text ranking: they add matches, they never outrank a
 * bookmark that contains the words typed, and every filter still applies to them.
 */
import { describe, expect, it } from "vitest";
import type { Bookmark } from "../../../shared/types";
import { buildLibraryIndex, select } from "../engine";
import { buildIndex } from "../library";
import { parseQuery } from "../query";

function row(id: string, title: string, extra: Partial<Bookmark> = {}): Bookmark {
  return {
    id,
    url: `https://${id}.example/`,
    title,
    description: "",
    domain: `${id}.example`,
    category: "Other",
    tags: [],
    folderId: null,
    boardIds: [],
    addedAt: 1,
    visitCount: 0,
    health: { status: "unchecked" },
    preview: { method: "card" },
    ...extra,
  };
}

const rows = [
  row("words", "Cheap flights to Lisbon"),
  row("meaning", "Budget airline sale"),
  row("tagged", "Low cost carriers", { tags: ["work"] }),
  row("other", "Pasta recipe"),
];
const paths = new Map<string, string>();
const index = buildLibraryIndex(rows, paths);
const text = buildIndex(rows, paths);

function titles(query: string, meaning: Map<string, number> | null) {
  const { positions } = select(index, [], text, { query: parseQuery(query), scope: "all", sort: "relevance", meaning });
  return Array.from(positions, (position) => index.rows[position].id);
}

describe("meaning in the engine", () => {
  const meaning = new Map([
    ["meaning", 0.8],
    ["tagged", 0.7],
    ["words", 0.75],
  ]);

  it("adds bookmarks that share no word with the query, after the ones that do", () => {
    expect(titles("cheap flights", null)).toEqual(["words"]);
    expect(titles("cheap flights", meaning)).toEqual(["words", "meaning", "tagged"]);
  });

  it("keeps every filter on meaning matches", () => {
    expect(titles("cheap flights tag:work", meaning)).toEqual(["tagged"]);
  });
});
