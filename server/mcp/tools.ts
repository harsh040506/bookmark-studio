/**
 * The tools Claude sees. Each one is a single operation answered by the browser
 * (`src/lib/mcp-ops.ts`); this file only describes them and passes the arguments along.
 *
 * Descriptions are written for the model reading them: what the tool is for, when to reach
 * for it, and what comes back.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import type { OpName } from "../../shared/mcp-protocol";
import { NotConnectedError, type LinkHub } from "./link-hub";

const id = z.string().min(1).max(200);
const ids = z.array(id).min(1);
const folderTarget = z
  .string()
  .max(200)
  .nullable()
  .describe("A folder id from list_folders, or null for no folder (the top level).");

const SCOPES = ["all", "recent", "review", "favorites", "duplicates", "untagged", "archived", "cleanup", "rediscover", "trash"] as const;
const SORTS = ["relevance", "recent", "oldest", "title", "visits", "domain", "custom"] as const;

/** What Claude is told when no browser has paired, with steps the person can follow. */
export const NOT_CONNECTED =
  "Bookmark Studio isn't connected. Ask the person to open their browser with the Bookmark Studio extension and check that Settings → Claude → Let Claude use this library is on. It connects within half a minute.";

/** What every tool answers when the connector was started without a usable pairing key. */
export const NO_KEY =
  "This Claude connector has no pairing key. In Bookmark Studio, open Settings → Claude, switch the connection on and copy the setup for Claude again: it includes the key.";

/** A tool result holding `value` as indented JSON. */
function text(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value, null, 1) }] };
}

/** A tool result marked as an error, so Claude reads `message` as a failure. */
function failure(message: string) {
  return { content: [{ type: "text" as const, text: message }], isError: true };
}

/**
 * Registers every tool on `server`. With no hub (no usable key) the tools are still listed,
 * so Claude can explain what is missing instead of finding no tools at all.
 */
export function registerTools(server: McpServer, hub: LinkHub | null): void {
  const run = async (op: OpName, args: unknown) => {
    if (!hub) return failure(NO_KEY);
    try {
      return text(await hub.call(op, args));
    } catch (error) {
      if (error instanceof NotConnectedError) return failure(error.message ? `${NOT_CONNECTED} (${error.message})` : NOT_CONNECTED);
      return failure(error instanceof Error ? error.message : String(error));
    }
  };

  /* ------------------------------------------------------------- reading */

  server.registerTool(
    "library_overview",
    {
      title: "Library overview",
      description:
        "Start here. Counts, the most used sites, tags and folders, the ten most recently saved bookmarks, and the search syntax. Use it to get your bearings before searching or reorganising.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => run("overview", {}),
  );

  server.registerTool(
    "search_bookmarks",
    {
      title: "Search bookmarks",
      description:
        'Finds bookmarks with the same search as the app: words match titles, descriptions, notes, saved page text and folder names, with typo correction. Filters can go in the query (tag:design site:github.com is:unread kind:video after:2024-01-01 "last 30 days") or in the fields below. When the person has switched on "Search by meaning" in Bookmark Studio, results also include bookmarks that say the same thing in other words (matched_by_meaning is then true). Returns short summaries; call get_bookmarks for full text. Pages through results with offset.',
      inputSchema: {
        query: z.string().max(500).optional().describe("Words and filters. Leave empty to list by the sort order."),
        folder_id: z.string().max(200).optional().describe("Only bookmarks in this folder (and its subfolders unless include_subfolders is false)."),
        include_subfolders: z.boolean().optional(),
        tag: z.string().max(200).optional().describe("Only bookmarks with this tag."),
        scope: z.enum(SCOPES).optional().describe('"review" is the reading queue, "cleanup" holds duplicates and look-alike images, "rediscover" holds bookmarks saved over three months ago and never opened, "trash" the trash.'),
        sort: z.enum(SORTS).optional().describe("Defaults to relevance when there are words, else newest first."),
        limit: z.number().int().min(1).max(100).optional().describe("Default 20."),
        offset: z.number().int().min(0).optional(),
        by_meaning: z
          .boolean()
          .optional()
          .describe("Set false to match words only, even when search by meaning is on. It runs on the person's device."),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) => run("search", args),
  );

  server.registerTool(
    "get_bookmarks",
    {
      title: "Read bookmarks",
      description:
        "Everything known about up to 20 bookmarks: full description, the person's note, author, headings and the text of the page as Bookmark Studio saved it (cut to text_limit characters each). Use it to read, summarise or compare saved pages.",
      inputSchema: {
        ids: z.array(id).min(1).max(20),
        text_limit: z.number().int().min(0).max(50_000).optional().describe("Characters of page text per bookmark. Default 6000."),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) => run("get", args),
  );

  server.registerTool(
    "list_folders",
    {
      title: "List folders",
      description: "Every folder with its id, full path and how many bookmarks sit directly in it. Pass under to list only what is inside one folder.",
      inputSchema: { under: z.string().max(200).optional() },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) => run("list_folders", args),
  );

  server.registerTool(
    "list_tags",
    {
      title: "List tags",
      description: "Every tag with how many bookmarks carry it, most used first.",
      inputSchema: { limit: z.number().int().min(1).max(5000).optional() },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) => run("list_tags", args),
  );

  server.registerTool(
    "list_smart_collections",
    {
      title: "List smart collections",
      description: "Saved searches the person keeps in the sidebar, with the query each one runs.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => run("list_collections", {}),
  );

  /* ------------------------------------------------------------- changing */

  server.registerTool(
    "save_bookmark",
    {
      title: "Save a bookmark",
      description:
        "Saves a web address to the library. If it is already saved (under any spelling of the address) nothing changes and the existing bookmark is returned. Needs the person to allow changes in Bookmark Studio.",
      inputSchema: {
        url: z.string().min(1).max(4096),
        title: z.string().max(500).optional(),
        folder_id: z.string().max(200).nullable().optional(),
        tags: z.array(z.string().max(200)).max(50).optional(),
        note: z.string().max(10_000).optional().describe("The person's own note about why it was saved."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (args) => run("save", args),
  );

  server.registerTool(
    "update_bookmarks",
    {
      title: "Change bookmarks",
      description:
        "Tags, files, retitles or annotates up to 1000 bookmarks at once. Only the fields given change. add_tags and remove_tags adjust each bookmark's tags; set_tags replaces them. Every change shows in Bookmark Studio's activity log. Needs the person to allow changes.",
      inputSchema: {
        ids,
        add_tags: z.array(z.string().max(200)).max(50).optional(),
        remove_tags: z.array(z.string().max(200)).max(50).optional(),
        set_tags: z.array(z.string().max(200)).max(50).optional(),
        folder_id: folderTarget.optional(),
        title: z.string().max(500).optional().describe("Only with a single id."),
        note: z.string().max(10_000).optional().describe("Replaces the note. An empty string removes it."),
        favorite: z.boolean().optional(),
        archived: z.boolean().optional(),
        restore_from_trash: z.boolean().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (args) => run("update", args),
  );

  server.registerTool(
    "create_folder",
    {
      title: "Create a folder",
      description: "Makes a folder, at the top level or inside parent_id. Returns its id and path. Needs the person to allow changes.",
      inputSchema: { name: z.string().min(1).max(200), parent_id: z.string().max(200).nullable().optional() },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (args) => run("create_folder", args),
  );

  server.registerTool(
    "rename_folder",
    {
      title: "Rename a folder",
      description: "Renames a folder. Needs the person to allow changes.",
      inputSchema: { folder_id: id, name: z.string().min(1).max(200) },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (args) => run("rename_folder", args),
  );

  server.registerTool(
    "move_folder",
    {
      title: "Move a folder",
      description:
        "Moves a folder, with everything in it, inside another folder or to the top level (parent_id null). A folder can't go inside itself. Needs the person to allow changes.",
      inputSchema: { folder_id: id, parent_id: folderTarget },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (args) => run("move_folder", args),
  );

  server.registerTool(
    "create_smart_collection",
    {
      title: "Create a smart collection",
      description:
        "Adds a saved search to the person's sidebar that always shows whatever matches the query, using the search_bookmarks syntax. Needs the person to allow changes.",
      inputSchema: { name: z.string().min(1).max(200), query: z.string().min(1).max(500) },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (args) => run("create_collection", args),
  );

  server.registerTool(
    "move_to_trash",
    {
      title: "Move bookmarks to the trash",
      description:
        "Moves bookmarks to Bookmark Studio's trash. Nothing is deleted: the person can restore them (or update_bookmarks with restore_from_trash). Confirm with the person before trashing more than a handful. Needs the person to allow changes.",
      inputSchema: { ids },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (args) => run("trash", args),
  );
}
