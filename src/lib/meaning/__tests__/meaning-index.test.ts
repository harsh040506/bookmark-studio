import { describe, expect, it } from "vitest";
import type { Bookmark } from "../../../../shared/types";
import { MeaningIndex, meaningText } from "../meaning-index";
import { modelFromFiles } from "../model-files";
import { modelBytes, tokenizerBytes } from "./fixture";

const model = modelFromFiles(tokenizerBytes(), modelBytes());

describe("MeaningIndex", () => {
  it("finds rows that say the same thing in other words", () => {
    const index = new MeaningIndex(model);
    index.sync([
      { id: "air", text: "Budget airline deals" },
      { id: "food", text: "Pasta recipe" },
      { id: "blank", text: "zzz" },
    ]);
    const matches = index.search("cheap flights");
    expect(matches[0].id).toBe("air");
    expect(matches.map((match) => match.id)).not.toContain("blank");
    expect(index.search("cheap flights", { floor: 0.9 }).map((match) => match.id)).toEqual(["air"]);
  });

  it("embeds only what changed and forgets what went", () => {
    const index = new MeaningIndex(model);
    expect(index.sync([{ id: "a", text: "travel" }, { id: "b", text: "food" }])).toBe(2);
    expect(index.sync([{ id: "a", text: "travel" }, { id: "b", text: "pasta recipe" }])).toBe(1);
    expect(index.sync([{ id: "a", text: "travel" }])).toBe(0);
    expect(index.size).toBe(1);
  });

  it("does the same in steps, yielding between them", async () => {
    const index = new MeaningIndex(model);
    let pauses = 0;
    const sources = Array.from({ length: 10 }, (_, n) => ({ id: `r${n}`, text: n % 2 ? "travel" : "food" }));
    expect(await index.syncInSteps(sources, 3, async () => void (pauses += 1))).toBe(10);
    expect(pauses).toBe(3);
    expect(await index.syncInSteps(sources.slice(0, 4), 3, async () => undefined)).toBe(0);
    expect(index.size).toBe(4);
  });

  it("finds a row's neighbours, not the row itself", () => {
    const index = new MeaningIndex(model);
    index.sync([
      { id: "a", text: "cheap flights" },
      { id: "b", text: "budget airline" },
      { id: "c", text: "pasta" },
    ]);
    expect(index.similar("a").map((match) => match.id)).toEqual(["b"]);
  });
});

describe("meaningText", () => {
  it("uses what describes the bookmark, and only the last folder name", () => {
    const bookmark = {
      id: "x",
      title: "Skyscanner",
      description: "Compare flights",
      category: "Travel",
      tags: ["trips"],
      meta: { headings: ["Search flights"], keywords: ["airfare"] },
    } as unknown as Bookmark;
    const text = meaningText(bookmark, "work / travel ideas");
    expect(text).toContain("Skyscanner");
    expect(text).toContain("airfare");
    expect(text).toContain("travel ideas");
    expect(text).not.toContain("work");
  });
});
