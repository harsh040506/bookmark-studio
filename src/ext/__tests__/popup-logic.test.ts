import { describe, expect, it } from "vitest";
import { matchFolders } from "../popup-logic";

const folders = [
  { id: "1", path: "Work" },
  { id: "2", path: "Work / Design" },
  { id: "3", path: "Personal / Design ideas" },
  { id: "4", path: "Recipes" },
];

describe("matchFolders", () => {
  it("lists every folder before anything is typed, up to the limit", () => {
    expect(matchFolders(folders, "", 3).map((folder) => folder.id)).toEqual(["1", "2", "3"]);
  });

  it("needs every word and prefers a folder whose own name starts with the text", () => {
    expect(matchFolders(folders, "des", 10).map((folder) => folder.id)).toEqual(["2", "3"]);
    expect(matchFolders(folders, "work des", 10).map((folder) => folder.id)).toEqual(["2"]);
    expect(matchFolders(folders, "nothing", 10)).toEqual([]);
  });
});
