/**
 * A WordPiece tokenizer that reads a Hugging Face `tokenizer.json`.
 *
 * ## Why not a library
 *
 * The tokenizer libraries that read this format bring an ONNX or WebAssembly runtime with
 * them, and the extension's service worker cannot load either without loosening its
 * content security policy. The model used for meaning search is a static one (see
 * `static-model.ts`), so the tokenizer is the only part that needs reproducing, and for
 * BERT-style WordPiece that is a hundred lines.
 *
 * ## What it reproduces
 *
 * The three stages `tokenizers` runs for a BERT vocabulary: the BertNormalizer (clean
 * control characters, space out CJK ideographs, lower-case, strip accents), the
 * BertPreTokenizer (split on whitespace and on every punctuation character), and greedy
 * longest-match WordPiece with a continuation prefix. Special tokens are never added,
 * which matches how model2vec encodes.
 *
 * Anything else in the file (a different model type, a pre-tokenizer it does not know) is
 * refused when the file is read, with a message, rather than tokenised slightly wrong.
 * Slightly wrong tokens give slightly wrong vectors, and nothing downstream would notice.
 */

/** A tokenizer read from a `tokenizer.json`, reduced to what the static model needs. */
export interface WordPieceTokenizer {
  /** Token ids for a piece of text, unknown pieces dropped. */
  encode(text: string): number[];
  /** One more than the largest token id in the vocabulary. */
  vocabSize: number;
  /** The id of the unknown-word token, or null when the vocabulary has none. */
  unknownId: number | null;
}

interface TokenizerJson {
  normalizer?: {
    type?: string;
    clean_text?: boolean;
    handle_chinese_chars?: boolean;
    strip_accents?: boolean | null;
    lowercase?: boolean;
  } | null;
  pre_tokenizer?: { type?: string } | null;
  model?: {
    type?: string;
    unk_token?: string;
    continuing_subword_prefix?: string;
    max_input_chars_per_word?: number;
    vocab?: Record<string, number>;
  };
}

/** A `tokenizer.json` this reader cannot reproduce exactly; the message says which part. */
export class TokenizerFormatError extends Error {}

/**
 * Builds a tokenizer from a parsed `tokenizer.json`, or throws {@link TokenizerFormatError}
 * when the file asks for any stage this module does not implement.
 */
export function readTokenizer(json: unknown): WordPieceTokenizer {
  const file = json as TokenizerJson;
  const model = file?.model;
  if (!model || model.type !== "WordPiece" || !model.vocab || typeof model.vocab !== "object") {
    throw new TokenizerFormatError("This model's tokenizer is not a WordPiece vocabulary.");
  }
  const normalizerType = file.normalizer?.type;
  if (file.normalizer && normalizerType !== "BertNormalizer") {
    throw new TokenizerFormatError(`This model's text normaliser (${normalizerType}) is not supported.`);
  }
  const preType = file.pre_tokenizer?.type;
  if (file.pre_tokenizer && preType !== "BertPreTokenizer" && preType !== "Whitespace" && preType !== "WhitespaceSplit") {
    throw new TokenizerFormatError(`This model's word splitter (${preType}) is not supported.`);
  }

  const vocab = new Map<string, number>();
  let largest = -1;
  for (const [piece, id] of Object.entries(model.vocab)) {
    if (typeof id !== "number") continue;
    vocab.set(piece, id);
    if (id > largest) largest = id;
  }

  const normalizer = file.normalizer ?? null;
  const lowercase = normalizer?.lowercase ?? false;
  // `tokenizers` strips accents whenever lowercasing, unless told outright not to.
  const stripAccents = normalizer ? (normalizer.strip_accents ?? lowercase) : false;
  const cleanText = normalizer?.clean_text ?? false;
  const chinese = normalizer?.handle_chinese_chars ?? false;
  const splitPunctuation = preType === "BertPreTokenizer";

  const prefix = model.continuing_subword_prefix ?? "##";
  const maxChars = model.max_input_chars_per_word ?? 100;
  const unknownId = model.unk_token !== undefined ? (vocab.get(model.unk_token) ?? null) : null;

  function normalise(text: string): string {
    let value = text;
    if (cleanText) value = clean(value);
    if (chinese) value = spaceIdeographs(value);
    // Only text outside ASCII can carry an accent; skip the decomposition for the rest.
    if (stripAccents && /[^\x00-\x7f]/.test(value)) value = value.normalize("NFD").replace(/\p{Mn}/gu, "");
    if (lowercase) value = value.toLowerCase();
    return value;
  }

  function wordPiece(word: string, out: number[]): void {
    // Most words are in the vocabulary whole; skip splitting them into characters.
    const whole = vocab.get(word);
    if (whole !== undefined && word.length <= maxChars) {
      out.push(whole);
      return;
    }
    const chars = Array.from(word);
    if (chars.length > maxChars) return;
    const pieces: number[] = [];
    let start = 0;
    while (start < chars.length) {
      let end = chars.length;
      let found: number | undefined;
      while (start < end) {
        let candidate = chars.slice(start, end).join("");
        if (start > 0) candidate = prefix + candidate;
        found = vocab.get(candidate);
        if (found !== undefined) break;
        end -= 1;
      }
      // One unmatched piece makes the whole word unknown, as in BERT. Unknown ids are
      // dropped rather than kept, which is what model2vec does before pooling.
      if (found === undefined) return;
      pieces.push(found);
      start = end;
    }
    for (const id of pieces) out.push(id);
  }

  return {
    vocabSize: largest + 1,
    unknownId,
    encode(text: string): number[] {
      const ids: number[] = [];
      for (const word of splitWords(normalise(text), splitPunctuation)) {
        wordPiece(word, ids);
      }
      return ids;
    },
  };
}

function clean(text: string): string {
  // Whitespace first: tabs and new lines are control characters too, and become spaces
  // rather than vanishing, so the words either side stay apart.
  return text.replace(/[\u0000\ufffd]/g, "").replace(/\s/gu, " ").replace(/[\p{Cc}\p{Cf}]/gu, "");
}

const IDEOGRAPHS =
  /([\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff\u{20000}-\u{2a6df}\u{2a700}-\u{2b73f}\u{2b740}-\u{2b81f}\u{2b820}-\u{2ceaf}\u{2f800}-\u{2fa1f}])/gu;

function spaceIdeographs(text: string): string {
  return text.replace(IDEOGRAPHS, " $1 ");
}

/** BERT counts every ASCII symbol as punctuation, not only the Unicode P categories. */
function isPunctuation(char: string): boolean {
  const code = char.codePointAt(0)!;
  if ((code >= 33 && code <= 47) || (code >= 58 && code <= 64) || (code >= 91 && code <= 96) || (code >= 123 && code <= 126)) {
    return true;
  }
  return /\p{P}/u.test(char);
}

function* splitWords(text: string, splitPunctuation: boolean): Generator<string> {
  for (const chunk of text.split(/\s+/u)) {
    if (!chunk) continue;
    // Plain letters and digits, by far the usual case, need no character walk.
    if (!splitPunctuation || /^[\p{L}\p{N}]+$/u.test(chunk)) {
      yield chunk;
      continue;
    }
    let current = "";
    for (const char of chunk) {
      if (isPunctuation(char)) {
        if (current) yield current;
        current = "";
        yield char;
      } else {
        current += char;
      }
    }
    if (current) yield current;
  }
}
