/**
 * A static embedding model: one vector per token, averaged.
 *
 * ## Why this kind of model
 *
 * Meaning search has to run inside the extension's service worker (so Claude can search by
 * meaning too), inside a website with a strict content security policy, and on old
 * laptops. A transformer needs an ONNX or WebAssembly runtime for all three, a few hundred
 * megabytes of memory, and seconds per thousand bookmarks. A static model needs none of
 * that: a sentence's vector is the average of its tokens' vectors, which is a table lookup
 * and a sum. Ten thousand bookmarks of sixty words each embed in about a second, in plain
 * JavaScript, against minutes for a small transformer.
 *
 * The trade is quality. A static model does not read word order, so it finds "cheap
 * flights" for a bookmark about budget airlines but cannot tell "dog bites man" from "man
 * bites dog". For telling bookmarks apart by topic that is the right trade.
 *
 * ## The file format
 *
 * The models are model2vec distillations, stored as safetensors: an 8-byte little-endian
 * header length, a JSON header naming each tensor's type, shape and byte range, then the
 * raw bytes. The table is the `embeddings` tensor. Newer files may add `weights` (one
 * multiplier per token) and `mapping` (token id to table row); both are honoured.
 */
import type { WordPieceTokenizer } from "./tokenizer";

/** A model file that cannot be read; its message is fit to show in Settings. */
export class ModelFormatError extends Error {}

interface TensorInfo {
  dtype: string;
  shape: number[];
  data_offsets: [number, number];
}

/** The tensors a static model needs, decoded to typed arrays. */
export interface StaticTensors {
  /** `rows` × `dimensions` numbers, one row per vocabulary entry. */
  embeddings: Float32Array;
  rows: number;
  dimensions: number;
  /** One multiplier per token id, when the file has them. */
  weights: Float32Array | null;
  /** Token id to table row, when the file's table is smaller than its vocabulary. */
  mapping: Int32Array | null;
}

/** How many tokens of one text are read. Matches model2vec's own default cut-off. */
export const MAX_TOKENS = 512;

/**
 * Decodes a model2vec safetensors file. Throws {@link ModelFormatError} for anything that
 * is not a well-formed file with an `embeddings` table.
 */
export function readSafetensors(buffer: ArrayBuffer): StaticTensors {
  if (buffer.byteLength < 8) throw new ModelFormatError("The model file is empty.");
  const view = new DataView(buffer);
  const headerLength = Number(view.getBigUint64(0, true));
  if (headerLength <= 0 || 8 + headerLength > buffer.byteLength) {
    throw new ModelFormatError("The model file is damaged.");
  }
  let header: Record<string, TensorInfo>;
  try {
    header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, headerLength)));
  } catch {
    throw new ModelFormatError("The model file is damaged.");
  }
  const dataStart = 8 + headerLength;

  const embeddingInfo = header.embeddings;
  if (!embeddingInfo || embeddingInfo.shape?.length !== 2) {
    throw new ModelFormatError("The model file has no embedding table.");
  }
  const [rows, dimensions] = embeddingInfo.shape;
  const embeddings = toFloat32(buffer, dataStart, embeddingInfo);
  if (embeddings.length !== rows * dimensions) throw new ModelFormatError("The model file is damaged.");

  const weights = header.weights ? toFloat32(buffer, dataStart, header.weights) : null;
  const mapping = header.mapping ? toInt32(buffer, dataStart, header.mapping) : null;
  return { embeddings, rows, dimensions, weights, mapping };
}

function slice(buffer: ArrayBuffer, dataStart: number, info: TensorInfo): ArrayBuffer {
  const [from, to] = info.data_offsets;
  if (!(from >= 0 && to >= from && dataStart + to <= buffer.byteLength)) {
    throw new ModelFormatError("The model file is damaged.");
  }
  // Copied out rather than viewed in place: a typed array over the original needs its
  // offset aligned to the element size, and the header length makes no such promise.
  return buffer.slice(dataStart + from, dataStart + to);
}

function toFloat32(buffer: ArrayBuffer, dataStart: number, info: TensorInfo): Float32Array {
  const bytes = slice(buffer, dataStart, info);
  switch (info.dtype) {
    case "F32":
      return new Float32Array(bytes);
    case "F16": {
      const halves = new Uint16Array(bytes);
      const out = new Float32Array(halves.length);
      for (let index = 0; index < halves.length; index += 1) out[index] = halfToFloat(halves[index]);
      return out;
    }
    case "F64":
      return Float32Array.from(new Float64Array(bytes));
    default:
      throw new ModelFormatError(`The model stores numbers as ${info.dtype}, which is not supported.`);
  }
}

function toInt32(buffer: ArrayBuffer, dataStart: number, info: TensorInfo): Int32Array {
  const bytes = slice(buffer, dataStart, info);
  switch (info.dtype) {
    case "I32":
      return new Int32Array(bytes);
    case "I64":
      return Int32Array.from(new BigInt64Array(bytes), (value) => Number(value));
    default:
      throw new ModelFormatError(`The model's token mapping is ${info.dtype}, which is not supported.`);
  }
}

function halfToFloat(half: number): number {
  const sign = half & 0x8000 ? -1 : 1;
  const exponent = (half >> 10) & 0x1f;
  const fraction = half & 0x3ff;
  if (exponent === 0) return sign * 2 ** -14 * (fraction / 1024);
  if (exponent === 0x1f) return fraction ? Number.NaN : sign * Number.POSITIVE_INFINITY;
  return sign * 2 ** (exponent - 15) * (1 + fraction / 1024);
}

/** A tokenizer and its embedding table, ready to turn text into vectors. */
export class StaticModel {
  readonly dimensions: number;

  constructor(
    private readonly tokenizer: WordPieceTokenizer,
    private readonly tensors: StaticTensors,
  ) {
    this.dimensions = tensors.dimensions;
  }

  /**
   * The text's vector, unit length, or null when none of its words are in the vocabulary.
   *
   * Null rather than a zero vector so a caller cannot mistake "no idea" for "unrelated to
   * everything", which would sort a title in a foreign script below every real match.
   */
  embed(text: string): Float32Array | null {
    const ids = this.tokenizer.encode(text);
    const { embeddings, dimensions, rows, weights, mapping } = this.tensors;
    const sum = new Float32Array(dimensions);
    let used = 0;
    for (let step = 0; step < ids.length && step < MAX_TOKENS; step += 1) {
      const id = ids[step];
      const row = mapping ? mapping[id] : id;
      if (row === undefined || row < 0 || row >= rows) continue;
      const weight = weights ? (weights[id] ?? 1) : 1;
      const base = row * dimensions;
      for (let column = 0; column < dimensions; column += 1) sum[column] += embeddings[base + column] * weight;
      used += 1;
    }
    if (!used) return null;
    // Unit length whatever the model's own `normalize` setting says: search compares
    // directions, and a dot product of unit vectors is the cosine without a division.
    let length = 0;
    for (let column = 0; column < dimensions; column += 1) length += sum[column] * sum[column];
    length = Math.sqrt(length);
    if (!length) return null;
    for (let column = 0; column < dimensions; column += 1) sum[column] /= length;
    return sum;
  }
}

/** Cosine of two unit vectors. */
export function dot(left: Float32Array, right: Float32Array): number {
  let total = 0;
  for (let index = 0; index < left.length; index += 1) total += left[index] * right[index];
  return total;
}
