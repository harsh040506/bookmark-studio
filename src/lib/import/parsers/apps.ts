/**
 * Exports from read-later and tab apps whose files the generic readers get only half right.
 *
 * The generic JSON reader (`structured.ts`) finds the biggest array of things with a URL,
 * which loses what these apps put around it: Toby's lists, Linkwarden's nested collections,
 * Karakeep's address inside `content`, Omnivore's labels and archive state, OneTab's groups.
 * Each reader here knows one shape and leaves anything else to the generic one.
 *
 * Every file is untrusted: walks are loops with a depth or count bound, never recursion, and
 * every string goes through the same clean-up as the other readers.
 */
import type { ParsedFile, RawItem } from "../types";
import { parseFlexibleDate } from "./csv";
import { cleanTags, cleanText, isUsableUrl, parseUrlList } from "./structured";

const MAX_DEPTH = 64;

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function date(value: unknown): number | undefined {
  if (typeof value === "number") return parseFlexibleDate(String(Math.round(value)));
  return typeof value === "string" ? parseFlexibleDate(value) : undefined;
}

function readJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function result(items: RawItem[], skipped: number, empty: string): ParsedFile {
  return { items, skipped, warnings: items.length ? [] : [empty] };
}

const NOT_JSON: ParsedFile = { items: [], skipped: 0, warnings: ["The file is not valid JSON."] };

/* ----------------------------------------------------------------- Toby */

/**
 * Toby: `{ lists: [{ title, cards: [{ url, title, customTitle, customDescription }] }] }`, and
 * in newer exports the lists sit inside `groups` (or `spaces`) with a name of their own.
 */
export function parseToby(text: string): ParsedFile {
  const document = readJson(text);
  if (document === undefined) return NOT_JSON;
  const items: RawItem[] = [];
  let skipped = 0;
  let order = 0;

  const queue: { value: unknown; path: string[] }[] = [{ value: document, path: [] }];
  while (queue.length) {
    const { value, path } = queue.shift()!;
    if (path.length > 8) continue;
    if (Array.isArray(value)) {
      for (const entry of value) queue.push({ value: entry, path });
      continue;
    }
    if (!isRecord(value)) continue;
    const name = cleanText(value.title ?? value.name);
    if (Array.isArray(value.cards)) {
      const folderPath = name ? [...path, name] : path;
      for (const card of value.cards) {
        if (!isRecord(card) || !isUsableUrl(card.url)) {
          skipped += 1;
          continue;
        }
        items.push({
          url: card.url.trim(),
          title: cleanText(card.customTitle) || cleanText(card.title) || undefined,
          description: cleanText(card.customDescription) || cleanText(card.description) || undefined,
          folderPath: folderPath.length ? folderPath : undefined,
          tags: cleanTags(asArray(value.labels).map((label) => (isRecord(label) ? label.title ?? label.name : label))),
          order: order++,
        });
      }
      continue;
    }
    // The export's own top level has no folder of its own, but a group or space that
    // holds lists does, so its name leads the path of every list inside it.
    const nested = value !== document && name ? [...path, name] : path;
    for (const key of ["lists", "groups", "spaces", "collections"]) {
      if (Array.isArray(value[key])) queue.push({ value: value[key], path: nested });
    }
  }
  return result(items, skipped, "No Toby lists with cards were found.");
}

/* ------------------------------------------------------------- Omnivore */

/**
 * Omnivore's export is a zip of `metadata_*.json` files, each an array of
 * `{ title, description, author, url, state, labels, savedAt }`. Import one file at a time.
 */
export function parseOmnivore(text: string): ParsedFile {
  const document = readJson(text);
  if (document === undefined) return NOT_JSON;
  const items: RawItem[] = [];
  let skipped = 0;
  let order = 0;
  for (const entry of asArray(document)) {
    if (!isRecord(entry) || !isUsableUrl(entry.url)) {
      skipped += 1;
      continue;
    }
    items.push({
      url: entry.url.trim(),
      title: cleanText(entry.title) || undefined,
      description: cleanText(entry.description) || undefined,
      author: cleanText(entry.author) || undefined,
      tags: cleanTags(asArray(entry.labels).map((label) => (isRecord(label) ? label.name : label))),
      addedAt: date(entry.savedAt),
      archived: String(entry.state ?? "").toLowerCase() === "archived",
      order: order++,
    });
  }
  return result(items, skipped, "No Omnivore articles with an address were found.");
}

/* ------------------------------------------------------------- Karakeep */

/**
 * Karakeep (formerly Hoarder): `{ bookmarks: [{ title, note, tags, createdAt, archived,
 * favourited, content: { type: "link", url } }] }`. Text notes and uploaded files have no
 * address and are counted as skipped.
 */
export function parseKarakeep(text: string): ParsedFile {
  const document = readJson(text);
  if (document === undefined) return NOT_JSON;
  const items: RawItem[] = [];
  let skipped = 0;
  let order = 0;
  for (const entry of asArray(isRecord(document) ? document.bookmarks : document)) {
    const content = isRecord(entry) && isRecord(entry.content) ? entry.content : null;
    const url = content?.url ?? (isRecord(entry) ? entry.url : undefined);
    if (!isRecord(entry) || !isUsableUrl(url)) {
      skipped += 1;
      continue;
    }
    items.push({
      url: url.trim(),
      title: cleanText(entry.title) || cleanText(content?.title) || undefined,
      description: cleanText(content?.description) || undefined,
      note: cleanText(entry.note) || undefined,
      tags: cleanTags(asArray(entry.tags).map((tag) => (isRecord(tag) ? tag.name : tag))),
      addedAt: date(entry.createdAt),
      favorite: entry.favourited === true || entry.favorited === true,
      archived: entry.archived === true,
      order: order++,
    });
  }
  return result(items, skipped, "No Karakeep bookmarks with an address were found.");
}

/* ----------------------------------------------------------- Linkwarden */

/**
 * Linkwarden's backup: `{ collections: [{ id, name, parentId, links: [{ name, url, description,
 * tags: [{ name }], createdAt }] }] }`. Collections nest through `parentId`, so each link's
 * folder is its collection's chain of names, walked with a bound in case the file loops.
 */
export function parseLinkwarden(text: string): ParsedFile {
  const document = readJson(text);
  if (document === undefined) return NOT_JSON;
  const collections = asArray(isRecord(document) ? document.collections : null).filter(isRecord);
  const byId = new Map(collections.map((collection) => [String(collection.id), collection]));
  const pathOf = (collection: Json): string[] => {
    const names: string[] = [];
    const seen = new Set<string>();
    let current: Json | undefined = collection;
    while (current && names.length < MAX_DEPTH) {
      const id = String(current.id);
      if (seen.has(id)) break;
      seen.add(id);
      const name = cleanText(current.name);
      if (name) names.unshift(name);
      current = current.parentId === null || current.parentId === undefined ? undefined : byId.get(String(current.parentId));
    }
    return names;
  };

  const items: RawItem[] = [];
  let skipped = 0;
  let order = 0;
  for (const collection of collections) {
    const folderPath = pathOf(collection);
    for (const link of asArray(collection.links)) {
      if (!isRecord(link) || !isUsableUrl(link.url)) {
        skipped += 1;
        continue;
      }
      items.push({
        url: link.url.trim(),
        title: cleanText(link.name) || cleanText(link.title) || undefined,
        description: cleanText(link.description) || undefined,
        tags: cleanTags(asArray(link.tags).map((tag) => (isRecord(tag) ? tag.name : tag))),
        folderPath: folderPath.length ? folderPath : undefined,
        addedAt: date(link.createdAt),
        order: order++,
      });
    }
  }
  return result(items, skipped, "No Linkwarden links were found.");
}

/* ---------------------------------------------------------------- OneTab */

/**
 * OneTab's "Export URLs": one `address | title` per line, with a blank line between the groups
 * of tabs that were sent to OneTab together. Each group becomes a folder when there are several.
 */
export function parseOneTab(text: string): ParsedFile {
  const groups = text.split(/\r?\n\s*\r?\n/).map((group) => parseUrlList(group)).filter((group) => group.items.length);
  const items: RawItem[] = [];
  let skipped = 0;
  let order = 0;
  groups.forEach((group, index) => {
    skipped += group.skipped;
    for (const item of group.items) {
      items.push({ ...item, folderPath: groups.length > 1 ? ["OneTab", `Group ${index + 1}`] : ["OneTab"], order: order++ });
    }
  });
  return result(items, skipped, "No http(s) addresses were found.");
}
