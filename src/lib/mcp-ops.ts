/**
 * What Claude can ask of the library through the connector, answered from `HeadlessLibrary`.
 *
 * The connector (`server/mcp`) checks arguments against its tool schemas, but this side checks
 * them again: it holds the data, and a connector is only a program on the same computer.
 *
 * Results are shaped for a reader that is a language model: plain names, folder paths spelt
 * out, dates as ISO strings, long text cut to a stated length, and no internal fields such as
 * stamps, hashes or preview images.
 */
import { itemKind, type Bookmark } from "../../shared/types";
import { isWriteOp, type OpName } from "../../shared/mcp-protocol";
import { cleanTags, type HeadlessLibrary, type LibraryView, type SearchOptions } from "./headless";

/* ------------------------------------------------------------ argument checks */

class ArgumentError extends Error {}

type Args = Record<string, unknown>;

function asArgs(value: unknown): Args {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Args) : {};
}

function str(args: Args, key: string, max = 2000, required = false): string | undefined {
  const value = args[key];
  if (value === undefined || value === null || value === "") {
    if (required) throw new ArgumentError(`"${key}" is required.`);
    return undefined;
  }
  if (typeof value !== "string") throw new ArgumentError(`"${key}" must be text.`);
  return value.slice(0, max);
}

/** `undefined` when absent, `null` for an explicit "no folder" / top level. */
function folderArg(args: Args, key: string): string | null | undefined {
  if (!(key in args)) return undefined;
  const value = args[key];
  if (value === null || value === "" || value === "none" || value === "root") return null;
  if (typeof value !== "string") throw new ArgumentError(`"${key}" must be a folder id or null.`);
  return value.slice(0, 200);
}

function num(args: Args, key: string, fallback: number, min: number, max: number): number {
  const value = args[key];
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value)) throw new ArgumentError(`"${key}" must be a number.`);
  return Math.min(max, Math.max(min, Math.floor(value)));
}

function bool(args: Args, key: string): boolean | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "boolean") throw new ArgumentError(`"${key}" must be true or false.`);
  return value;
}

function strings(args: Args, key: string, max = 1000): string[] | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  const list = typeof value === "string" ? [value] : value;
  if (!Array.isArray(list) || list.some((entry) => typeof entry !== "string")) {
    throw new ArgumentError(`"${key}" must be a list of text.`);
  }
  return (list as string[]).slice(0, max).map((entry) => entry.slice(0, 200));
}

/* ------------------------------------------------------------ shaping results */

const iso = (at: number | undefined) => (at ? new Date(at).toISOString().slice(0, 10) : undefined);
const cut = (text: string | undefined, max: number) =>
  !text ? undefined : text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;

/**
 * One bookmark as a search or overview lists it: enough to recognise and refer to it by id,
 * with optional flags left out when they are false so a long list stays short.
 */
export interface BookmarkSummary {
  id: string;
  title: string;
  url: string;
  site: string;
  folder: string | null;
  folder_id: string | null;
  tags: string[];
  saved: string | undefined;
  kind: string;
  description?: string;
  note?: string;
  favorite?: true;
  archived?: true;
  in_trash?: true;
  link_status?: string;
}

/** Shapes a bookmark as a `BookmarkSummary`, with its folder written as a full path. */
export function summarise(row: Bookmark, folderPaths: Map<string, string>): BookmarkSummary {
  return {
    id: row.id,
    title: row.title,
    url: row.url,
    site: row.domain,
    folder: row.folderId ? (folderPaths.get(row.folderId) ?? null) : null,
    folder_id: row.folderId,
    tags: row.tags,
    saved: iso(row.importedAt ?? row.addedAt),
    kind: itemKind(row),
    description: cut(row.summary || row.description, 280),
    note: cut(row.note, 280),
    favorite: row.favorite || undefined,
    archived: row.archived || undefined,
    in_trash: row.trashedAt ? true : undefined,
    link_status: row.health.status === "unchecked" || row.health.status === "live" ? undefined : row.health.status,
  };
}

/**
 * Everything worth reading about one bookmark, page text included up to `textLimit`
 * characters. When the page has not been read yet, `page_text_note` says so rather than
 * leaving the reader to guess why there is no text.
 */
export function details(row: Bookmark, folderPaths: Map<string, string>, textLimit: number) {
  const meta = row.meta;
  const pageText = meta?.text ?? row.text;
  return {
    ...summarise(row, folderPaths),
    description: row.description || undefined,
    summary: row.summary || undefined,
    note: row.note || undefined,
    text: row.text ? cut(row.text, textLimit) : undefined,
    author: meta?.author ?? row.author ?? undefined,
    published: meta?.publishedAt,
    reading_minutes: meta?.readingMinutes,
    headings: meta?.headings?.slice(0, 40),
    last_opened: iso(row.lastVisitedAt),
    times_opened: row.visitCount || undefined,
    added_in_browser: iso(row.addedAt),
    archive_copy: row.health.archiveUrl,
    page_text: !row.text && pageText ? cut(pageText, textLimit) : undefined,
    page_text_note: pageText
      ? undefined
      : "The page hasn't been read yet, so only its title and description are known. Bookmark Studio reads pages in the background when page access is allowed.",
  };
}

function countBy<T>(items: Iterable<T>, key: (item: T) => string | string[] | null | undefined, top: number) {
  const counts = new Map<string, number>();
  for (const item of items) {
    const keys = key(item);
    for (const entry of Array.isArray(keys) ? keys : keys ? [keys] : []) counts.set(entry, (counts.get(entry) ?? 0) + 1);
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, top)
    .map(([name, count]) => ({ name, count }));
}

function overview(view: LibraryView) {
  const live = view.bookmarks.filter((row) => !row.trashedAt);
  const dead = live.filter((row) => row.health.status === "dead").length;
  const recent = [...live]
    .sort((a, b) => (b.importedAt ?? b.addedAt) - (a.importedAt ?? a.addedAt))
    .slice(0, 10)
    .map((row) => summarise(row, view.folderPaths));
  return {
    bookmarks: live.length,
    in_trash: view.bookmarks.length - live.length,
    folders: view.folders.length,
    smart_collections: view.smart.length,
    favorites: live.filter((row) => row.favorite).length,
    untagged: live.filter((row) => !row.tags.length).length,
    broken_links: dead,
    top_sites: countBy(live, (row) => row.domain, 12),
    top_tags: countBy(live, (row) => row.tags, 20),
    top_folders: countBy(live, (row) => (row.folderId ? view.folderPaths.get(row.folderId) : null), 12),
    recently_saved: recent,
    search_syntax:
      'Words match titles, descriptions, notes, page text and folder names, and typos are corrected. Filters can be mixed with words: tag:design, site:github.com, folder:"Work / Clients", kind:image (or video, note, link), is:favorite, is:untagged, is:unread, is:dead, is:duplicate, has:note, before:2024-01-01, after:2023-06-01, and phrases such as "last 30 days" or "in 2023".',
  };
}

/* ------------------------------------------------------------ operations */

/** What one call runs against: the library and whether changes are allowed. */
export interface OpContext {
  library: HeadlessLibrary;
  /** The person's switch in Settings → Claude. Read-only unless it's on. */
  allowChanges: boolean;
}

const WHO = "by Claude";

/**
 * Runs one connector operation and returns a plain object ready to send back as JSON.
 *
 * Write operations are refused unless `allowChanges` is on. Bad arguments throw an `Error`
 * whose message is written to be shown as is, since the caller passes it straight back.
 */
export async function runOp(context: OpContext, op: OpName, rawArgs: unknown): Promise<unknown> {
  const args = asArgs(rawArgs);
  const { library } = context;
  if (isWriteOp(op) && !context.allowChanges) {
    throw new ArgumentError(
      "Bookmark Studio is set to read-only for Claude. The person can allow changes in Bookmark Studio under Settings → Claude.",
    );
  }

  switch (op) {
    case "overview":
      return overview(await library.read());

    case "search": {
      const view = await library.read();
      const options: SearchOptions = {
        query: str(args, "query", 500) ?? "",
        folderId: folderArg(args, "folder_id") ?? null,
        includeSubfolders: bool(args, "include_subfolders"),
        tag: str(args, "tag", 200) ?? null,
        scope: str(args, "scope", 40) as SearchOptions["scope"],
        sort: str(args, "sort", 40) as SearchOptions["sort"],
        limit: num(args, "limit", 20, 1, 100),
        offset: num(args, "offset", 0, 0, 1_000_000),
      };
      const result = await library.search({ ...options, byMeaning: bool(args, "by_meaning") });
      return {
        total: result.total,
        offset: options.offset,
        returned: result.items.length,
        more: (options.offset ?? 0) + result.items.length < result.total,
        corrected: result.corrections.length ? result.corrections : undefined,
        matched_by_meaning: result.byMeaning || undefined,
        items: result.items.map((row) => summarise(row, view.folderPaths)),
      };
    }

    case "get": {
      const ids = strings(args, "ids", 20) ?? [];
      if (!ids.length) throw new ArgumentError('"ids" needs at least one bookmark id.');
      const textLimit = num(args, "text_limit", 6000, 0, 50_000);
      const view = await library.read();
      const rows: Bookmark[] = [];
      const missing: string[] = [];
      for (const id of ids) {
        const row = await library.get(id);
        if (row) rows.push(row);
        else missing.push(id);
      }
      return { items: rows.map((row) => details(row, view.folderPaths, textLimit)), missing: missing.length ? missing : undefined };
    }

    case "list_folders": {
      const folders = await library.folders();
      const under = folderArg(args, "under");
      if (under) {
        const parent = folders.find((folder) => folder.id === under);
        if (!parent) throw new ArgumentError("There is no folder with that id.");
        return folders.filter((folder) => folder.path.startsWith(`${parent.path} / `));
      }
      return folders;
    }

    case "list_tags":
      return (await library.tags()).slice(0, num(args, "limit", 500, 1, 5000));

    case "list_collections": {
      const view = await library.read();
      return view.smart.map((collection) => ({ id: collection.id, name: collection.name, query: collection.query }));
    }

    case "save": {
      const view = await library.read();
      const result = await library.save({
        url: str(args, "url", 4096, true) as string,
        title: str(args, "title", 500),
        folderId: folderArg(args, "folder_id") ?? null,
        tags: cleanTags(strings(args, "tags", 50) ?? []),
        note: str(args, "note", 10_000),
      });
      return {
        created: result.created,
        message: result.created ? "Saved." : "That page was already saved, so nothing changed.",
        bookmark: summarise(result.bookmark, view.folderPaths),
      };
    }

    case "update": {
      const ids = strings(args, "ids", 1000) ?? [];
      if (!ids.length) throw new ArgumentError('"ids" needs at least one bookmark id.');
      const add = cleanTags(strings(args, "add_tags", 50) ?? []);
      const remove = new Set(cleanTags(strings(args, "remove_tags", 50) ?? []));
      const replace = strings(args, "set_tags", 50);
      const folderId = folderArg(args, "folder_id");
      const title = str(args, "title", 500)?.trim();
      const note = args.note === undefined ? undefined : (str(args, "note", 10_000) ?? "");
      const favorite = bool(args, "favorite");
      const archived = bool(args, "archived");
      const restore = bool(args, "restore_from_trash");
      if (title && ids.length > 1) throw new ArgumentError("A title can only be set on one bookmark at a time.");
      if (folderId) {
        const view = await library.read();
        if (!view.folders.some((folder) => folder.id === folderId)) throw new ArgumentError("There is no folder with that id.");
      }
      const now = Date.now();
      const { updated, missing } = await library.patch(
        ids,
        (row) => {
          let tags = replace ? cleanTags(replace) : row.tags.filter((tag) => !remove.has(tag));
          for (const tag of add) if (!tags.includes(tag)) tags = [...tags, tag];
          return {
            ...row,
            tags,
            folderId: folderId === undefined ? row.folderId : folderId,
            title: title || row.title,
            editedAt: title && title !== row.title ? now : row.editedAt,
            note: note === undefined ? row.note : note.trim() || undefined,
            favorite: favorite === undefined ? row.favorite : favorite || undefined,
            archived: archived === undefined ? row.archived : archived || undefined,
            trashedAt: restore ? undefined : row.trashedAt,
          };
        },
        { kind: folderId !== undefined ? "move" : add.length || remove.size || replace ? "tag" : "edit", summary: `Changed ${ids.length} ${WHO}` },
      );
      return { updated: updated.length, missing: missing.length ? missing : undefined };
    }

    case "create_folder": {
      const folder = await library.createFolder(str(args, "name", 200, true) as string, folderArg(args, "parent_id") ?? null);
      const view = await library.read();
      return { id: folder.id, path: view.folderPaths.get(folder.id) ?? folder.name };
    }

    case "rename_folder": {
      const folder = await library.renameFolder(str(args, "folder_id", 200, true) as string, str(args, "name", 200, true) as string);
      const view = await library.read();
      return { id: folder.id, path: view.folderPaths.get(folder.id) ?? folder.name };
    }

    case "move_folder": {
      const parent = folderArg(args, "parent_id");
      const folder = await library.moveFolder(str(args, "folder_id", 200, true) as string, parent ?? null);
      const view = await library.read();
      return { id: folder.id, path: view.folderPaths.get(folder.id) ?? folder.name };
    }

    case "create_collection": {
      const collection = await library.createSmartCollection(
        str(args, "name", 200, true) as string,
        str(args, "query", 500, true) as string,
      );
      return { id: collection.id, name: collection.name, query: collection.query };
    }

    case "trash": {
      const ids = strings(args, "ids", 1000) ?? [];
      if (!ids.length) throw new ArgumentError('"ids" needs at least one bookmark id.');
      const at = Date.now();
      const { updated, missing } = await library.patch(
        ids,
        (row) => (row.trashedAt ? null : { ...row, trashedAt: at }),
        { kind: "trash", summary: `Moved ${ids.length} to the trash ${WHO}` },
      );
      return {
        moved_to_trash: updated.length,
        missing: missing.length ? missing : undefined,
        message: "Nothing is deleted: the person can restore these from the trash in Bookmark Studio.",
      };
    }

    default:
      throw new ArgumentError(`Unknown operation "${String(op)}".`);
  }
}
