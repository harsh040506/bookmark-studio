/**
 * The library without a screen.
 *
 * Everything in `hooks/useLibrary.ts` assumes a React tree: state, refs, toasts and an undo
 * stack. Three callers have none of that. The extension's service worker answers the
 * toolbar popup, the right-click menu and the keyboard shortcut; the same worker answers
 * Claude through the local connector (`lib/claude-link.ts`, with the operations themselves
 * in `lib/mcp-ops.ts`); and the Windows app's window runs that link too
 * (`lib/desktop-link.ts`). They all need to read and change the library, and they must do it
 * the way the interface does, or the other copy of the library (and every open window)
 * would see something different.
 *
 * So this module reads through `db.ts`, answers questions with the same engine the search
 * box uses (`engine.ts`, `query.ts`, `fuzzy.ts`), and writes through the same `db.ts`
 * functions, which stamp every row for the other copy. Every write sets `changedAt`,
 * because each one is a person's decision, made through a button or an assistant they
 * asked, and is announced to open windows exactly as `commit` announces its own.
 *
 * What it deliberately does not do: create entries in the browser's own bookmarks. With a
 * window open, the window's two-way sync turns the browser's "created" event into a row of
 * its own, and the two writes would race. Rows saved here live in the library only, the
 * same as an imported row. Changes to rows that already came from the browser are another
 * matter; see `HeadlessHooks.browser`.
 */
import type { ActivityEntry, Bookmark, Folder, SmartCollection, SortMode } from "../../shared/types";
import { classify, suggestTags } from "./classify";
import * as db from "./db";
import { isVideoUrl, thumbnailUrl } from "./embeds";
import { buildLibraryIndex, select, type LibraryIndex, type Scope } from "./engine";
import { expandQuery, Vocabulary } from "./fuzzy";
import { buildFolderPaths, buildIndex, folderMoveProblem, MAX_FOLDER_DEPTH } from "./library";
import { MeaningIndex, meaningSources, scoresById } from "./meaning/meaning-index";
import type { StaticModel } from "./meaning/static-model";
import { parseQuery } from "./query";
import { createSmartCollection } from "./smart";
import { announceCommit, subscribeSync } from "./sync";
import type { TfIdfIndex } from "./tfidf";
import { canonicalUrl, getDomain } from "./text";
import { normalizeUserUrl } from "./url-input";

/** A new row id: the prefix, a base-36 timestamp and a random tail, e.g. `bmk_…`. */
export function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

/* ----------------------------------------------------------------- saving */

/** What a save asks for. Only `url` is required; the rest is filled in as the app would. */
export interface SaveInput {
  url: string;
  title?: string;
  folderId?: string | null;
  tags?: string[];
  note?: string;
  /** "image" for a picture saved from the right-click menu. */
  kind?: "link" | "image";
  /** A picture to show on the card before the page has been read. */
  imageUrl?: string;
}

const MAX_TITLE = 500;
const MAX_NOTE = 10_000;
const MAX_TAGS = 50;
const MAX_TAG_LENGTH = 60;

/** Lower-cased, trimmed, de-duplicated tags with no "#", the way the tag editor stores them. */
export function cleanTags(tags: readonly unknown[] | undefined): string[] {
  const seen = new Set<string>();
  for (const value of tags ?? []) {
    if (typeof value !== "string") continue;
    const tag = value.trim().replace(/^#+/, "").replace(/\s+/g, " ").toLowerCase().slice(0, MAX_TAG_LENGTH);
    if (tag) seen.add(tag);
    if (seen.size >= MAX_TAGS) break;
  }
  return [...seen];
}

/** "design, ui  #inspiration" → ["design", "ui", "inspiration"]. */
export function parseTagText(text: string): string[] {
  return cleanTags(text.split(/[,\n]|\s(?=#)/));
}

/**
 * A new row for a saved page, built the way the Add dialog builds one.
 *
 * Pure, so the popup, the menu and the assistants get identical rows and a test can pin
 * the shape. Throws a readable error for an address that cannot be saved.
 */
export function bookmarkForSave(input: SaveInput, folderPaths: Map<string, string>, now = Date.now()): Bookmark {
  const checked = normalizeUserUrl(input.url ?? "");
  if (!checked.ok) throw new Error(checked.error);
  const url = checked.url;
  const folderId = input.folderId ?? null;
  const folderPath = folderId ? (folderPaths.get(folderId) ?? "") : "";
  const title = (input.title ?? "").trim().slice(0, MAX_TITLE) || getDomain(url);
  const typed = cleanTags(input.tags);
  const image = input.kind === "image";
  const note = input.note?.trim().slice(0, MAX_NOTE);
  return {
    id: newId("bmk"),
    url,
    title,
    domain: getDomain(url),
    description: "",
    category: classify({ url, title, folderPath }),
    tags: typed.length ? typed : suggestTags({ url, title, folderPath }),
    folderId,
    boardIds: [],
    addedAt: now,
    importedAt: now,
    changedAt: now,
    visitCount: 0,
    note: note || undefined,
    health: { status: "unchecked" },
    preview: { method: "card", imageUrl: safeImage(input.imageUrl) ?? (image ? url : (thumbnailUrl(url) ?? undefined)) },
    kind: image ? "image" : isVideoUrl(url) ? "video" : undefined,
  };
}

function safeImage(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** "Tabs · 11 Dec 2026, 14:05", the name a "save all tabs" folder gets. */
export function tabsFolderName(now = new Date()): string {
  const date = now.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const time = now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return `Tabs · ${date}, ${time}`;
}

/* -------------------------------------------------------------- the view */

/** Everything a read needs, built once from a snapshot and reused until the library changes. */
export interface LibraryView {
  bookmarks: Bookmark[];
  folders: Folder[];
  smart: SmartCollection[];
  folderPaths: Map<string, string>;
  index: LibraryIndex;
  textIndex: TfIdfIndex;
  vocabulary: Vocabulary;
  byUrl: Map<string, Bookmark>;
}

/**
 * Builds the indexes and lookups for a snapshot. `byUrl` keys canonical URLs to the first
 * row outside the trash, so a save can tell when an address is already in the library.
 */
export function buildView(snapshot: Pick<db.Snapshot, "bookmarks" | "folders" | "smart">): LibraryView {
  const folderPaths = buildFolderPaths(snapshot.folders);
  const index = buildLibraryIndex(snapshot.bookmarks, folderPaths);
  const textIndex = buildIndex(snapshot.bookmarks, folderPaths);
  const byUrl = new Map<string, Bookmark>();
  for (const row of snapshot.bookmarks) {
    if (!row.url || row.trashedAt) continue;
    const key = canonicalUrl(row.url);
    if (!byUrl.has(key)) byUrl.set(key, row);
  }
  return {
    bookmarks: snapshot.bookmarks,
    folders: snapshot.folders,
    smart: snapshot.smart,
    folderPaths,
    index,
    textIndex,
    vocabulary: new Vocabulary(textIndex.vocabulary()),
    byUrl,
  };
}

/** A search as a caller describes it; unknown sorts and scopes fall back to the defaults. */
export interface SearchOptions {
  query?: string;
  folderId?: string | null;
  /** Include bookmarks in folders below `folderId` (the default, as in the app). */
  includeSubfolders?: boolean;
  tag?: string | null;
  scope?: Scope;
  sort?: SortMode;
  limit?: number;
  offset?: number;
  /** Closeness in meaning by id, when meaning search is on (see `lib/meaning`). */
  meaning?: Map<string, number> | null;
}

/** One page of search results, with the corrections and filters the query was read as. */
export interface SearchResult {
  total: number;
  items: Bookmark[];
  corrections: { from: string; to: string }[];
  understood: string[];
  /** Whether matches by meaning were blended in. */
  byMeaning: boolean;
}

const SORTS: SortMode[] = ["custom", "recent", "oldest", "title", "visits", "domain", "relevance"];
const SCOPES: Scope[] = ["all", "recent", "review", "favorites", "duplicates", "untagged", "archived", "cleanup", "rediscover", "trash"];

/**
 * Runs a search through the same engine as the search box. Sorts by relevance when there
 * are words to rank by, otherwise by newest; pages are capped at 200 rows.
 */
export function searchView(view: LibraryView, options: SearchOptions = {}): SearchResult {
  const parsed = parseQuery(options.query ?? "");
  const expanded = parsed.terms.length ? expandQuery(parsed.terms, view.vocabulary) : { terms: parsed.terms, corrections: [] };
  const query = { ...parsed, terms: expanded.terms, corrections: expanded.corrections };
  const requested = options.sort && SORTS.includes(options.sort) ? options.sort : undefined;
  const sort: SortMode = requested ?? (query.terms.length ? "relevance" : "recent");
  const scope: Scope = options.scope && SCOPES.includes(options.scope) ? options.scope : "all";
  const { positions } = select(view.index, view.folders, view.textIndex, {
    query,
    scope,
    folderId: options.folderId ?? null,
    tag: options.tag ?? null,
    sort,
    meaning: options.meaning ?? null,
  });
  let matches: number[] = Array.from(positions);
  // The engine shows a folder with everything below it, as the app does; an assistant
  // sometimes wants only what sits directly inside.
  if (options.folderId && options.includeSubfolders === false) {
    matches = matches.filter((position) => view.index.rows[position].folderId === options.folderId);
  }
  const offset = Math.max(0, Math.floor(options.offset ?? 0));
  const limit = Math.min(200, Math.max(1, Math.floor(options.limit ?? 20)));
  return {
    total: matches.length,
    items: matches.slice(offset, offset + limit).map((position) => view.index.rows[position]),
    corrections: expanded.corrections,
    understood: parsed.chips.map((chip) => chip.label),
    byMeaning: Boolean(options.meaning),
  };
}

/** A folder as listed to callers: its full path and how many bookmarks sit in it. */
export interface FolderSummary {
  id: string;
  name: string;
  parentId: string | null;
  path: string;
  /** Live bookmarks filed directly in this folder. */
  count: number;
}

/** Every folder with its path and direct count, sorted by path. */
export function folderSummaries(view: LibraryView): FolderSummary[] {
  const counts = new Map<string, number>();
  for (const row of view.bookmarks) {
    if (row.trashedAt || !row.folderId) continue;
    counts.set(row.folderId, (counts.get(row.folderId) ?? 0) + 1);
  }
  return view.folders
    .map((folder) => ({
      id: folder.id,
      name: folder.name,
      parentId: folder.parentId,
      path: view.folderPaths.get(folder.id) ?? folder.name,
      count: counts.get(folder.id) ?? 0,
    }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

/** Every tag on a bookmark outside the trash, most used first, ties alphabetical. */
export function tagCounts(view: LibraryView): { tag: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const row of view.bookmarks) {
    if (row.trashedAt) continue;
    for (const tag of row.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/* --------------------------------------------------------------- library */

/** What the hosting context plugs in; every hook is optional. */
export interface HeadlessHooks {
  /** After every write: let the other copy and the background queue know. */
  afterWrite?: (change: { changed: string[]; removed: string[]; shell: boolean }) => void;
  /**
   * The browser's own bookmarks, where this context can reach them (the extension's service
   * worker). Rows and folders that came from the browser are changed there too; otherwise the
   * next two-way sync would put back the browser's version, since there the browser wins.
   */
  browser?: BrowserMirror;
  /**
   * The meaning-search model, when the person has switched it on and it is on this device.
   * Never downloads: only the app's own Settings switch does that, where it is explained.
   */
  meaningModel?: () => Promise<StaticModel | null>;
  /**
   * True when this runs inside the library's own page (the Windows app's window). The page's
   * screen must hear of these writes too, and a broadcast never reaches its own page.
   */
  inPage?: boolean;
}

/** The few browser-bookmark writes a headless change needs. Each resolves false if refused. */
export interface BrowserMirror {
  moveBookmark(id: string, folderId: string | null): Promise<boolean>;
  retitleBookmark(id: string, title: string): Promise<boolean>;
  removeBookmark(id: string): Promise<boolean>;
  moveFolder(id: string, parentId: string | null): Promise<boolean>;
  renameFolder(id: string, name: string): Promise<boolean>;
}

/** Rows synced with the browser carry this source (see `lib/chrome-bookmarks.ts`). */
const BROWSER_SOURCE = "chrome";
/** Folders made by this app or an import have this prefix; the browser's own never do. */
const isBrowserFolder = (id: string) => !id.startsWith("fld_");

/** The outcome of a save: the row, and whether it was newly written. */
export interface SaveResult {
  bookmark: Bookmark;
  /** False when the address was already in the library; nothing was written. */
  created: boolean;
}

/**
 * One cached view of the library, rebuilt after any change from anywhere.
 *
 * Building the view reads the whole library, so it is kept between calls and dropped when
 * this context writes or another announces a change. A service worker that is stopped and
 * started again simply builds it once more.
 */
export class HeadlessLibrary {
  private view: Promise<LibraryView> | null = null;
  private version = 0;
  private readonly unsubscribe: () => void;
  private meaningModel: StaticModel | null = null;
  private meaningIndex: MeaningIndex | null = null;

  constructor(private readonly hooks: HeadlessHooks = {}) {
    this.unsubscribe = subscribeSync(() => this.invalidate());
  }

  /** Stops listening for changes from other contexts. */
  dispose(): void {
    this.unsubscribe();
  }

  /** Drops the cached view so the next read rebuilds it. */
  invalidate(): void {
    this.version += 1;
    this.view = null;
  }

  /** The cached view, building it from the database on first use or after a change. */
  read(): Promise<LibraryView> {
    if (!this.view) {
      const version = this.version;
      const building = db.loadSnapshot().then((snapshot) => buildView(snapshot));
      this.view = building;
      // A failed read is not remembered: the next call tries again.
      building.catch(() => {
        if (this.version === version) this.view = null;
      });
    }
    return this.view;
  }

  /** The row outside the trash holding this address, compared in canonical form, or null. */
  async findByUrl(url: string): Promise<Bookmark | null> {
    const checked = normalizeUserUrl(url);
    if (!checked.ok) return null;
    const view = await this.read();
    return view.byUrl.get(canonicalUrl(checked.url)) ?? null;
  }

  /** One row by id, read fresh from the database rather than the cached view. */
  async get(id: string): Promise<Bookmark | null> {
    const [row] = await db.getBookmarks([id]);
    return row ?? null;
  }

  /**
   * Search, blending in matches by meaning when the model is available.
   *
   * The vectors are kept between calls and brought up to date on each one, which embeds
   * only rows whose text changed since; the first call after the worker wakes embeds the
   * whole library, about a second per ten thousand bookmarks.
   */
  async search(options: SearchOptions & { byMeaning?: boolean }): Promise<SearchResult> {
    const view = await this.read();
    const text = parseQuery(options.query ?? "").text;
    let meaning: Map<string, number> | null = null;
    if (options.byMeaning !== false && text.trim() && this.hooks.meaningModel) {
      const model = await this.hooks.meaningModel().catch(() => null);
      if (model) {
        if (this.meaningModel !== model) {
          this.meaningModel = model;
          this.meaningIndex = new MeaningIndex(model);
        }
        this.meaningIndex!.sync(meaningSources(view.index));
        meaning = scoresById(this.meaningIndex!.search(text));
      }
    }
    return searchView(view, { ...options, meaning });
  }

  /** See `folderSummaries`. */
  async folders(): Promise<FolderSummary[]> {
    return folderSummaries(await this.read());
  }

  /** See `tagCounts`. */
  async tags(): Promise<{ tag: string; count: number }[]> {
    return tagCounts(await this.read());
  }

  /* ------------------------------------------------------------ writing */

  private async writeRows(rows: Bookmark[], activity: Omit<ActivityEntry, "id" | "at" | "count" | "undoable">): Promise<void> {
    if (!rows.length) return;
    await db.putBookmarks(rows);
    await db
      .appendActivity({ id: newId("act"), at: Date.now(), count: rows.length, undoable: false, ...activity })
      .catch(() => undefined);
    this.changed(rows.map((row) => row.id), [], false);
  }

  private changed(changed: string[], removed: string[], shell: boolean): void {
    this.invalidate();
    announceCommit({ changed, removed, shell }, { here: this.hooks.inPage });
    this.hooks.afterWrite?.({ changed, removed, shell });
  }

  private async folderOrThrow(id: string | null | undefined): Promise<string | null> {
    if (!id) return null;
    const view = await this.read();
    if (!view.folders.some((folder) => folder.id === id)) throw new Error("There is no folder with that id.");
    return id;
  }

  /** Saves one address, or returns the row that already holds it. */
  async save(input: SaveInput): Promise<SaveResult> {
    const folderId = await this.folderOrThrow(input.folderId);
    const view = await this.read();
    const row = bookmarkForSave({ ...input, folderId }, view.folderPaths);
    const existing = view.byUrl.get(canonicalUrl(row.url));
    if (existing) return { bookmark: existing, created: false };
    await this.writeRows([row], { kind: "create", summary: `Saved “${row.title}”` });
    return { bookmark: row, created: true };
  }

  /** Saves several addresses into one folder, skipping any already saved. */
  async saveMany(inputs: SaveInput[], folderId: string | null): Promise<{ saved: Bookmark[]; skipped: number }> {
    await this.folderOrThrow(folderId);
    const view = await this.read();
    const seen = new Set<string>();
    const rows: Bookmark[] = [];
    let skipped = 0;
    for (const input of inputs) {
      let row: Bookmark;
      try {
        row = bookmarkForSave({ ...input, folderId }, view.folderPaths);
      } catch {
        skipped += 1;
        continue;
      }
      const key = canonicalUrl(row.url);
      if (view.byUrl.has(key) || seen.has(key)) {
        skipped += 1;
        continue;
      }
      seen.add(key);
      rows.push(row);
    }
    await this.writeRows(rows, { kind: "create", summary: `Saved ${rows.length} tab${rows.length === 1 ? "" : "s"}` });
    return { saved: rows, skipped };
  }

  /** Makes a folder in the library only, refusing to nest deeper than imports do. */
  async createFolder(name: string, parentId: string | null = null): Promise<Folder> {
    const view = await this.read();
    const parent = await this.folderOrThrow(parentId);
    if (parent) {
      // Imports stop nesting at this depth; a folder made here does the same.
      const depth = (view.folderPaths.get(parent) ?? "").split(" / ").length;
      if (depth >= MAX_FOLDER_DEPTH) throw new Error("That folder is already nested as deep as folders go.");
    }
    const folder: Folder = { id: newId("fld"), name: name.trim().slice(0, 200) || "New folder", parentId: parent, addedAt: Date.now() };
    await db.putFolders([folder]);
    this.changed([], [], true);
    return folder;
  }

  /** Renames a folder, in the browser's bookmarks too when it came from there. */
  async renameFolder(id: string, name: string): Promise<Folder> {
    const view = await this.read();
    const folder = view.folders.find((entry) => entry.id === id);
    if (!folder) throw new Error("There is no folder with that id.");
    const trimmed = name.trim().slice(0, 200);
    if (!trimmed) throw new Error("A folder needs a name.");
    const next = { ...folder, name: trimmed, lastModifiedAt: Date.now() };
    if (this.hooks.browser && isBrowserFolder(id) && !(await this.hooks.browser.renameFolder(id, trimmed))) {
      throw new Error("The browser would not rename that folder.");
    }
    await db.putFolders([next]);
    this.changed([], [], true);
    return next;
  }

  /**
   * Moves a folder, refusing a move into itself or too deep. A folder from the browser's
   * bookmarks must stay among the browser's folders, since the browser has to move it too.
   */
  async moveFolder(id: string, parentId: string | null): Promise<Folder> {
    const view = await this.read();
    const folder = view.folders.find((entry) => entry.id === id);
    if (!folder) throw new Error("There is no folder with that id.");
    await this.folderOrThrow(parentId);
    const problem = folderMoveProblem(view.folders, id, parentId);
    if (problem) throw new Error(problem);
    const next = { ...folder, parentId, lastModifiedAt: Date.now() };
    if (this.hooks.browser && isBrowserFolder(id)) {
      if (parentId && !isBrowserFolder(parentId)) {
        throw new Error("A folder from the browser's bookmarks can only go inside another browser folder.");
      }
      if (!(await this.hooks.browser.moveFolder(id, parentId))) {
        throw new Error("The browser would not move that folder. Its own top-level folders stay where they are.");
      }
    }
    await db.putFolders([next]);
    this.changed([], [], true);
    return next;
  }

  /** Applies one change to several rows, as a person's change, and returns the new rows. */
  async patch(
    ids: string[],
    change: (row: Bookmark) => Bookmark | null,
    activity: Omit<ActivityEntry, "id" | "at" | "count" | "undoable">,
  ): Promise<{ updated: Bookmark[]; missing: string[] }> {
    const unique = [...new Set(ids)].slice(0, 1000);
    const rows = await db.getBookmarks(unique);
    const found = new Set(rows.map((row) => row.id));
    const now = Date.now();
    const updated: Bookmark[] = [];
    for (const row of rows) {
      const next = change(row);
      if (next) updated.push({ ...next, changedAt: now });
    }
    await this.writeRows(updated, activity);
    await this.mirror(rows, updated);
    return { updated, missing: unique.filter((id) => !found.has(id)) };
  }

  /**
   * Repeats a change in the browser's bookmarks for rows that live there too. After the
   * library write, so a refusal never loses the change here; the browser's copy then
   * drifts and the next sync settles it, as it does for the app's own edits.
   */
  private async mirror(before: Bookmark[], after: Bookmark[]): Promise<void> {
    const browser = this.hooks.browser;
    if (!browser) return;
    const previous = new Map(before.map((row) => [row.id, row]));
    for (const row of after) {
      const old = previous.get(row.id);
      if (!old || row.sourceId !== BROWSER_SOURCE || !row.url) continue;
      try {
        if (row.trashedAt && !old.trashedAt) {
          await browser.removeBookmark(row.id);
          continue;
        }
        if (row.folderId !== old.folderId && (row.folderId === null || isBrowserFolder(row.folderId))) {
          await browser.moveBookmark(row.id, row.folderId);
        }
        if (row.title !== old.title) await browser.retitleBookmark(row.id, row.title);
      } catch {
        // Best effort, as above.
      }
    }
  }

  /** Saves a search as a smart collection; the name defaults to the search itself. */
  async createSmartCollection(name: string, query: string): Promise<SmartCollection> {
    if (!query.trim()) throw new Error("A smart collection needs a search to match.");
    const collection = createSmartCollection(name.trim().slice(0, 200) || query.trim(), query);
    await db.putSmartCollections([collection]);
    this.changed([], [], true);
    return collection;
  }
}
