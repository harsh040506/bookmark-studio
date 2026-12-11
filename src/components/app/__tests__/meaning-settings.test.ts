import { describe, expect, it } from "vitest";
import { describeMeaning } from "../meaning-settings";

const base = { progress: 0, error: null, indexed: 0, version: 0 };

describe("describeMeaning", () => {
  it("says nothing while off", () => {
    expect(describeMeaning({ ...base, phase: "off" })).toBeNull();
  });

  it("gives download progress as a whole percentage", () => {
    expect(describeMeaning({ ...base, phase: "downloading", progress: 0.426 })?.text).toBe("Downloading the model: 43%");
  });

  it("counts what can be found once ready", () => {
    expect(describeMeaning({ ...base, phase: "ready", indexed: 1 })).toEqual({
      text: "On. 1 bookmark can be found by meaning.",
      tone: "success",
    });
    expect(describeMeaning({ ...base, phase: "ready", indexed: 1200 })?.text).toBe("On. 1,200 bookmarks can be found by meaning.");
  });

  it("passes the reason on when it fails", () => {
    expect(describeMeaning({ ...base, phase: "failed", error: "Hugging Face refused the download (503)." })).toMatchObject({
      tone: "danger",
      text: "Hugging Face refused the download (503).",
    });
  });
});
