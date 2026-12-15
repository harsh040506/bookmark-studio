/**
 * One vector per bookmark, kept in step with the library, and the lookups over them.
 *
 * ## Kept in memory, not stored
 *
 * Embedding with a static model is a table lookup per word, so a library of ten thousand
 * bookmarks is embedded in about a second. Storing the vectors would save that and
 * cost a second copy of every bookmark to keep in sync across the website, the extension
 * and undo. So they live here, are rebuilt when the app opens, and are updated per row
 * when a row's text changes. Each row remembers the text it was embedded from, which is
 * how an update knows what to skip.
 *
 * ## Why the vectors are bytes
 *
 * A 256-number vector is a kilobyte as floats and a quarter of that as signed bytes. The
 * rounding moves a cosine by about one part in a hundred, far below the gap between a
 * match and a near miss, and it keeps a fifty-thousand-row library to about twelve
 * megabytes instead of fifty.
 */
import type { Bookmark } from "../../../shared/types";
import type { LibraryIndex } from "../engine";
import type { StaticModel } from "./static-model";

const SCALE = 127;

/** Fields that say what a bookmark is about, in order of how much they say. */
export function meaningText(bookmark: Bookmark, folderPath = ""): string {
  const parts = [
    bookmark.title,
    bookmark.description,
    bookmark.summary ?? "",
    bookmark.category,
    bookmark.tags.join(" "),
    bookmark.note ?? "",
    bookmark.alt ?? "",
    // The last folder name only: "Work / Clients / Acme" is about Acme, and averaging in
    // "work" for every bookmark under it would pull them all towards each other.
    folderPath.split("/").pop()?.trim() ?? "",
    bookmark.meta?.siteName ?? "",
    ...(bookmark.meta?.keywords ?? []).slice(0, 12),
    ...(bookmark.meta?.headings ?? []).slice(0, 4),
    // A post or note has nothing but its own words; a page's body text is left out,
    // because averaging a thousand words lands every page in the same place.
    bookmark.text ? bookmark.text.slice(0, 600) : "",
  ];
  return parts.filter(Boolean).join(" \n ").slice(0, 2000);
}

/** One row to embed: its id and the text from {@link meaningText}. */
export interface MeaningSource {
  id: string;
  text: string;
}

/**
 * A row that came close, with its cosine similarity to the query: 1 is the same meaning,
 * and anything under the search's floor is never returned.
 */
export interface MeaningMatch {
  id: string;
  score: number;
}

interface Entry {
  text: string;
  vector: Int8Array | null;
}

/**
 * The vectors for one library under one model. Scores are plain dot products, which equal
 * cosines because the model hands back unit-length vectors.
 */
export class MeaningIndex {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly model: StaticModel) {}

  get size(): number {
    return this.entries.size;
  }

  /** Embeds new and changed rows and forgets ones that have gone. Returns rows embedded. */
  sync(sources: Iterable<MeaningSource>): number {
    const seen = new Set<string>();
    let embedded = 0;
    for (const source of sources) {
      seen.add(source.id);
      const existing = this.entries.get(source.id);
      if (existing && existing.text === source.text) continue;
      this.entries.set(source.id, { text: source.text, vector: this.quantise(this.model.embed(source.text)) });
      embedded += 1;
    }
    for (const id of [...this.entries.keys()]) {
      if (!seen.has(id)) this.entries.delete(id);
    }
    return embedded;
  }

  /**
   * The same as {@link sync}, giving the page back every few hundred rows.
   *
   * A first build over a large library is tens of thousands of lookups per row; done in
   * one go on the main thread it would drop frames while the app is opening.
   */
  async syncInSteps(sources: MeaningSource[], step = 400, pause: () => Promise<void> = nextTask): Promise<number> {
    let embedded = 0;
    for (let start = 0; start < sources.length; start += step) {
      for (const source of sources.slice(start, start + step)) {
        const existing = this.entries.get(source.id);
        if (existing && existing.text === source.text) continue;
        this.entries.set(source.id, { text: source.text, vector: this.quantise(this.model.embed(source.text)) });
        embedded += 1;
      }
      if (start + step < sources.length) await pause();
    }
    const seen = new Set(sources.map((source) => source.id));
    for (const id of [...this.entries.keys()]) {
      if (!seen.has(id)) this.entries.delete(id);
    }
    return embedded;
  }

  /**
   * Rows closest in meaning to a piece of text, best first.
   *
   * `floor` drops the long tail: with averaged word vectors almost everything is a little
   * related to almost everything, and returning it all would let a vague query pull in the
   * whole library at low scores.
   */
  search(text: string, options: { limit?: number; floor?: number } = {}): MeaningMatch[] {
    const query = this.quantise(this.model.embed(text));
    if (!query) return [];
    return this.nearest(query, null, options.limit ?? 80, options.floor ?? 0.3);
  }

  /** Rows closest in meaning to one row. */
  similar(id: string, options: { limit?: number; floor?: number } = {}): MeaningMatch[] {
    const vector = this.entries.get(id)?.vector;
    if (!vector) return [];
    return this.nearest(vector, id, options.limit ?? 20, options.floor ?? 0.4);
  }

  private nearest(query: Int8Array, skip: string | null, limit: number, floor: number): MeaningMatch[] {
    const matches: MeaningMatch[] = [];
    const divisor = SCALE * SCALE;
    for (const [id, entry] of this.entries) {
      if (id === skip || !entry.vector) continue;
      const vector = entry.vector;
      let total = 0;
      for (let index = 0; index < vector.length; index += 1) total += vector[index] * query[index];
      const score = total / divisor;
      if (score >= floor) matches.push({ id, score });
    }
    matches.sort((left, right) => right.score - left.score);
    return matches.slice(0, limit);
  }

  private quantise(vector: Float32Array | null): Int8Array | null {
    if (!vector) return null;
    const out = new Int8Array(vector.length);
    for (let index = 0; index < vector.length; index += 1) {
      out[index] = Math.max(-SCALE, Math.min(SCALE, Math.round(vector[index] * SCALE)));
    }
    return out;
  }
}

function nextTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** A query's matches as the engine wants them: id to closeness. */
export function scoresById(matches: MeaningMatch[]): Map<string, number> {
  return new Map(matches.map((match) => [match.id, match.score]));
}

/** The rows worth embedding: everything not in the trash. */
export function meaningSources(index: LibraryIndex): MeaningSource[] {
  const sources: MeaningSource[] = [];
  for (let position = 0; position < index.count; position += 1) {
    const row = index.rows[position];
    if (row.trashedAt) continue;
    sources.push({ id: row.id, text: meaningText(row, index.folderPath[position]) });
  }
  return sources;
}
