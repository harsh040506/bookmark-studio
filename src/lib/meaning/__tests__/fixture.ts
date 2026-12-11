/**
 * A tiny model in the real file formats, for tests: a dozen words on two topics.
 *
 * Travel words point one way and food words another, so a test can tell a match by
 * meaning from a match by spelling without downloading the real thing.
 */
export const VOCAB = [
  "[UNK]",
  "cheap",
  "flights",
  "budget",
  "airline",
  "##s",
  "recipe",
  "pasta",
  "cook",
  "##ing",
  "travel",
  "food",
  "cafe",
  "deals",
] as const;

const TRAVEL = new Set(["cheap", "flights", "budget", "airline", "travel", "deals"]);
const FOOD = new Set(["recipe", "pasta", "cook", "food", "cafe", "##ing"]);

export function tokenizerJson(overrides: Record<string, unknown> = {}): unknown {
  return {
    version: "1.0",
    normalizer: { type: "BertNormalizer", clean_text: true, handle_chinese_chars: true, strip_accents: null, lowercase: true },
    pre_tokenizer: { type: "BertPreTokenizer" },
    model: {
      type: "WordPiece",
      unk_token: "[UNK]",
      continuing_subword_prefix: "##",
      max_input_chars_per_word: 100,
      vocab: Object.fromEntries(VOCAB.map((piece, id) => [piece, id])),
    },
    ...overrides,
  };
}

/** The embedding table: four columns, travel on the first, food on the second. */
export function table(): number[][] {
  return VOCAB.map((piece, row) => [
    TRAVEL.has(piece) ? 1 : 0.05,
    FOOD.has(piece) ? 1 : 0.05,
    // A little per-word variation so no two words are identical.
    (row % 3) * 0.1,
    ((row + 1) % 2) * 0.1,
  ]);
}

/** Writes tensors as safetensors bytes. */
export function safetensors(
  tensors: Record<string, { dtype: "F32" | "F16" | "I32"; shape: number[]; values: number[] }>,
): ArrayBuffer {
  const header: Record<string, unknown> = {};
  const parts: Uint8Array[] = [];
  let offset = 0;
  for (const [name, tensor] of Object.entries(tensors)) {
    let bytes: Uint8Array;
    if (tensor.dtype === "F32") bytes = new Uint8Array(Float32Array.from(tensor.values).buffer);
    else if (tensor.dtype === "I32") bytes = new Uint8Array(Int32Array.from(tensor.values).buffer);
    else bytes = new Uint8Array(Uint16Array.from(tensor.values, toHalf).buffer);
    header[name] = { dtype: tensor.dtype, shape: tensor.shape, data_offsets: [offset, offset + bytes.byteLength] };
    parts.push(bytes);
    offset += bytes.byteLength;
  }
  // An odd-length header on purpose: real files make no alignment promise either.
  const json = new TextEncoder().encode(JSON.stringify({ __metadata__: { format: "pt" }, ...header }) + " ");
  const out = new Uint8Array(8 + json.byteLength + offset);
  new DataView(out.buffer).setBigUint64(0, BigInt(json.byteLength), true);
  out.set(json, 8);
  let cursor = 8 + json.byteLength;
  for (const part of parts) {
    out.set(part, cursor);
    cursor += part.byteLength;
  }
  return out.buffer;
}

export function modelBytes(dtype: "F32" | "F16" = "F32"): ArrayBuffer {
  const rows = table();
  return safetensors({ embeddings: { dtype, shape: [rows.length, 4], values: rows.flat() } });
}

export function tokenizerBytes(): ArrayBuffer {
  return new TextEncoder().encode(JSON.stringify(tokenizerJson())).buffer as ArrayBuffer;
}

/** IEEE half precision, good enough for the values above. */
function toHalf(value: number): number {
  const floats = new Float32Array([value]);
  const bits = new Uint32Array(floats.buffer)[0];
  const sign = (bits >> 16) & 0x8000;
  const exponent = ((bits >> 23) & 0xff) - 127 + 15;
  const mantissa = bits & 0x7fffff;
  if (value === 0) return sign;
  if (exponent <= 0) return sign;
  if (exponent >= 0x1f) return sign | 0x7c00;
  return sign | (exponent << 10) | (mantissa >> 13);
}
