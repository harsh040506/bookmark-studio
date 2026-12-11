import { describe, expect, it } from "vitest";
import { dot, ModelFormatError, readSafetensors, StaticModel } from "../static-model";
import { readTokenizer } from "../tokenizer";
import { modelBytes, safetensors, table, tokenizerJson, VOCAB } from "./fixture";

const tokenizer = readTokenizer(tokenizerJson());

describe("safetensors", () => {
  it("reads a float table", () => {
    const tensors = readSafetensors(modelBytes());
    expect(tensors.rows).toBe(VOCAB.length);
    expect(tensors.dimensions).toBe(4);
    expect(Array.from(tensors.embeddings.slice(4, 8))).toEqual(table()[1].map((value) => Math.fround(value)));
  });

  it("reads a half-precision table", () => {
    const tensors = readSafetensors(modelBytes("F16"));
    const expected = table().flat();
    for (let index = 0; index < expected.length; index += 1) {
      expect(tensors.embeddings[index]).toBeCloseTo(expected[index], 2);
    }
  });

  it("reads optional weights and a token mapping", () => {
    const tensors = readSafetensors(
      safetensors({
        embeddings: { dtype: "F32", shape: [2, 2], values: [1, 0, 0, 1] },
        weights: { dtype: "F32", shape: [3], values: [1, 2, 3] },
        mapping: { dtype: "I32", shape: [3], values: [0, 1, 1] },
      }),
    );
    expect(Array.from(tensors.weights!)).toEqual([1, 2, 3]);
    expect(Array.from(tensors.mapping!)).toEqual([0, 1, 1]);
  });

  it("refuses damaged files", () => {
    expect(() => readSafetensors(new ArrayBuffer(4))).toThrow(ModelFormatError);
    expect(() => readSafetensors(modelBytes().slice(0, 60))).toThrow(ModelFormatError);
    expect(() => readSafetensors(safetensors({ other: { dtype: "F32", shape: [1], values: [1] } }))).toThrow(/no embedding table/);
  });
});

describe("StaticModel", () => {
  const model = new StaticModel(tokenizer, readSafetensors(modelBytes()));

  it("gives unit-length vectors", () => {
    const vector = model.embed("cheap flights")!;
    expect(dot(vector, vector)).toBeCloseTo(1, 5);
  });

  it("puts texts on the same topic close together and others apart", () => {
    const flights = model.embed("cheap flights")!;
    const airline = model.embed("budget airline deals")!;
    const pasta = model.embed("pasta recipe")!;
    expect(dot(flights, airline)).toBeGreaterThan(0.9);
    expect(dot(flights, pasta)).toBeLessThan(0.5);
  });

  it("says it has no idea rather than returning zeros", () => {
    expect(model.embed("zebra quagga")).toBeNull();
    expect(model.embed("")).toBeNull();
  });
});
