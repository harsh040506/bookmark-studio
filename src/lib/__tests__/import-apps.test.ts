/**
 * Readers for apps whose exports carry structure the generic JSON reader would lose. The
 * sample files follow each app's documented export shape, trimmed to what the reader uses.
 */
import { describe, expect, it } from "vitest";
import { bestSource, detectInput, SOURCE_BY_ID } from "../import/catalog";
import { parseKarakeep, parseLinkwarden, parseOmnivore, parseOneTab, parseToby, parseWith } from "../import/parsers";

const detect = (name: string, text: string) => bestSource(detectInput(name, text.slice(0, 4096), text.length))?.id;

describe("Toby", () => {
  const file = JSON.stringify({
    version: 3,
    lists: [
      {
        title: "Research",
        labels: [],
        cards: [
          { title: "MDN", url: "https://developer.mozilla.org/", customTitle: "The web docs", customDescription: "Reference" },
          { title: "Nothing", url: "chrome://settings" },
        ],
      },
      { title: "Later", cards: [{ title: "Example", url: "https://example.com/" }] },
    ],
  });

  it("turns each list into a folder and keeps custom titles", () => {
    const parsed = parseToby(file);
    expect(parsed.items.map((item) => [item.url, item.title, item.folderPath])).toEqual([
      ["https://developer.mozilla.org/", "The web docs", ["Research"]],
      ["https://example.com/", "Example", ["Later"]],
    ]);
    expect(parsed.items[0].description).toBe("Reference");
    expect(parsed.skipped).toBe(1);
  });

  it("nests lists under their group in newer exports", () => {
    const parsed = parseToby(JSON.stringify({ groups: [{ name: "Work", lists: [{ title: "Docs", cards: [{ url: "https://a.example/" }] }] }] }));
    expect(parsed.items[0].folderPath).toEqual(["Work", "Docs"]);
  });

  it("is recognised without its name", () => {
    expect(detect("export.json", file)).toBe("toby");
  });
});

describe("Omnivore", () => {
  const file = JSON.stringify([
    {
      id: "1",
      slug: "a-post",
      title: "A post",
      description: "About things",
      author: "Sam",
      url: "https://blog.example/post",
      state: "Archived",
      labels: ["Design", "Long read"],
      savedAt: "2024-03-01T10:00:00.000Z",
    },
    { id: "2", slug: "note", title: "No address", url: "" },
  ]);

  it("keeps labels, author, saved date and archive state", () => {
    const parsed = parseOmnivore(file);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0]).toMatchObject({
      url: "https://blog.example/post",
      title: "A post",
      author: "Sam",
      tags: ["design", "long read"],
      archived: true,
      addedAt: Date.parse("2024-03-01T10:00:00.000Z"),
    });
    expect(parsed.skipped).toBe(1);
    expect(detect("metadata_0_to_20.json", file)).toBe("omnivore");
  });
});

describe("Karakeep", () => {
  const file = JSON.stringify({
    bookmarks: [
      {
        createdAt: 1_700_000_000,
        title: null,
        tags: ["rust", "tools"],
        content: { type: "link", url: "https://crates.example/", title: "Crates", description: "A registry" },
        note: "Check later",
        archived: false,
        favourited: true,
      },
      { createdAt: 1_700_000_100, title: "A thought", tags: [], content: { type: "text", text: "Hello" }, favourited: false },
    ],
  });

  it("reads the address inside content and keeps notes, tags and favourites", () => {
    const parsed = parseKarakeep(file);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0]).toMatchObject({
      url: "https://crates.example/",
      title: "Crates",
      description: "A registry",
      note: "Check later",
      tags: ["rust", "tools"],
      favorite: true,
      archived: false,
      addedAt: 1_700_000_000_000,
    });
    expect(parsed.skipped).toBe(1);
    expect(detect("export.json", file)).toBe("karakeep");
  });
});

describe("Linkwarden", () => {
  const file = JSON.stringify({
    name: "Me",
    collections: [
      { id: 1, name: "Work", parentId: null, links: [{ name: "Tracker", url: "https://tracker.example/", tags: [{ name: "Ops" }] }] },
      { id: 2, name: "Infra", parentId: 1, links: [{ name: "Status", url: "https://status.example/", createdAt: "2023-05-05T00:00:00Z" }] },
      { id: 3, name: "Loop A", parentId: 4, links: [{ url: "https://loop.example/" }] },
      { id: 4, name: "Loop B", parentId: 3, links: [] },
    ],
  });

  it("files links under their collection's full path", () => {
    const parsed = parseLinkwarden(file);
    const byUrl = new Map(parsed.items.map((item) => [item.url, item]));
    expect(byUrl.get("https://tracker.example/")).toMatchObject({ folderPath: ["Work"], tags: ["ops"] });
    expect(byUrl.get("https://status.example/")).toMatchObject({ folderPath: ["Work", "Infra"], addedAt: Date.parse("2023-05-05T00:00:00Z") });
  });

  it("stops at a loop of collections instead of hanging", () => {
    const parsed = parseLinkwarden(file);
    expect(parsed.items.find((item) => item.url === "https://loop.example/")?.folderPath).toEqual(["Loop B", "Loop A"]);
    expect(detect("backup.json", file)).toBe("linkwarden");
  });
});

describe("OneTab", () => {
  const file = [
    "https://a.example/ | First tab",
    "https://b.example/ | Second | with a bar",
    "",
    "https://c.example/ | Another group",
  ].join("\n");

  it("makes a folder per group of tabs", () => {
    const parsed = parseOneTab(file);
    expect(parsed.items.map((item) => [item.url, item.title, item.folderPath])).toEqual([
      ["https://a.example/", "First tab", ["OneTab", "Group 1"]],
      ["https://b.example/", "Second | with a bar", ["OneTab", "Group 1"]],
      ["https://c.example/", "Another group", ["OneTab", "Group 2"]],
    ]);
    expect(detect("tabs.txt", file)).toBe("onetab");
  });

  it("keeps a single group in one folder", () => {
    expect(parseOneTab("https://a.example/ | A\nhttps://b.example/ | B").items.every((item) => item.folderPath?.join() === "OneTab")).toBe(true);
  });
});

describe("the new readers", () => {
  it("are listed with their parsers, and refuse a broken file plainly", () => {
    for (const id of ["toby", "omnivore", "karakeep", "linkwarden", "onetab", "mymind"]) expect(SOURCE_BY_ID.has(id)).toBe(true);
    for (const parser of ["toby", "omnivore", "karakeep", "linkwarden"] as const) {
      expect(parseWith(parser, "{not json", { fileName: "x.json" }).warnings).toEqual(["The file is not valid JSON."]);
    }
  });
});
