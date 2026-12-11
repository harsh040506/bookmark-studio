import { describe, expect, it } from "vitest";
import { readTokenizer, TokenizerFormatError } from "../tokenizer";
import { tokenizerJson, VOCAB } from "./fixture";

const id = (piece: (typeof VOCAB)[number]) => VOCAB.indexOf(piece);

describe("WordPiece tokenizer", () => {
  const tokenizer = readTokenizer(tokenizerJson());

  it("lower-cases, splits off punctuation and drops what it doesn't know", () => {
    expect(tokenizer.encode("Cheap FLIGHTS!")).toEqual([id("cheap"), id("flights")]);
    expect(tokenizer.encode("cheap,flights")).toEqual([id("cheap"), id("flights")]);
    expect(tokenizer.encode("zebra")).toEqual([]);
  });

  it("splits a word into the longest pieces it knows", () => {
    expect(tokenizer.encode("airlines")).toEqual([id("airline"), id("##s")]);
    expect(tokenizer.encode("cooking")).toEqual([id("cook"), id("##ing")]);
  });

  it("drops the whole word when one piece of it is unknown, as BERT does", () => {
    expect(tokenizer.encode("cookxyz pasta")).toEqual([id("pasta")]);
  });

  it("treats tabs and new lines as spaces and stands each ideograph alone", () => {
    expect(tokenizer.encode("cheap\tflights\npasta")).toEqual([id("cheap"), id("flights"), id("pasta")]);
    expect(readTokenizer(tokenizerJson({ model: { type: "WordPiece", vocab: { 中: 0, 文: 1 } } })).encode("中文")).toEqual([0, 1]);
  });

  it("strips accents when lower-casing", () => {
    expect(tokenizer.encode("Café")).toEqual([id("cafe")]);
  });

  it("refuses tokenizers it would read wrong", () => {
    expect(() => readTokenizer({ model: { type: "Unigram", vocab: [] } })).toThrow(TokenizerFormatError);
    expect(() => readTokenizer(tokenizerJson({ pre_tokenizer: { type: "Metaspace" } }))).toThrow(TokenizerFormatError);
    expect(() => readTokenizer(tokenizerJson({ normalizer: { type: "NFKC" } }))).toThrow(TokenizerFormatError);
  });

  it("reports the vocabulary size and the unknown token", () => {
    expect(tokenizer.vocabSize).toBe(VOCAB.length);
    expect(tokenizer.unknownId).toBe(0);
  });
});
