/**
 * Markdown exports: a reading list people can paste into notes, and a context pack sized
 * for pasting into an AI chat.
 *
 * Both group by folder, because the folder is the one structure every library already has
 * and a flat list of thousands of links reads as noise. The context pack adds each
 * bookmark's own note and summary, since that is what lets a model answer "which of my
 * saved articles was about X" without fetching anything, and it stops at a size most chat
 * windows accept rather than producing a file nobody can paste.
 */
import type { Bookmark } from "../../shared/types";

/** A plain reading list, or the context pack with notes and summaries for an AI chat. */
export type MarkdownKind = "markdown" | "context";

/** What `buildMarkdownExport` needs besides the bookmarks themselves. */
export interface MarkdownOptions {
  kind: MarkdownKind;
  /** The display path of a folder, such as "Work / Research". */
  folderPath: (folderId: string) => string | undefined;
  now?: number;
  /** Characters at which the context pack stops adding bookmarks. */
  limit?: number;
}

/** The finished Markdown and how much of the list made it in. */
export interface MarkdownExport {
  text: string;
  /** How many bookmarks are in the text; the rest did not fit under the limit. */
  included: number;
}

/** Roughly 50,000 tokens: large enough to be useful, small enough for most chat windows. */
export const CONTEXT_PACK_LIMIT = 200_000;

const UNFILED = "Not in a folder";

/** Square brackets and backslashes would end or break the link text. */
function linkText(text: string): string {
  return text.replace(/[\\[\]]/g, (character) => `\\${character}`).replace(/\s+/g, " ").trim();
}

/** Spaces and parentheses would end the link target early. */
function linkTarget(url: string): string {
  return url.replace(/ /g, "%20").replace(/\(/g, "%28").replace(/\)/g, "%29");
}

function oneLine(text: string | undefined, max: number): string {
  const flat = (text ?? "").replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

function entry(bookmark: Bookmark, kind: MarkdownKind): string {
  const title = linkText(bookmark.title || bookmark.domain || bookmark.url || "Untitled");
  const linked = /^https?:\/\//i.test(bookmark.url) ? `[${title}](${linkTarget(bookmark.url)})` : title;
  const tags = bookmark.tags.length ? ` ${bookmark.tags.map((tag) => `#${tag.replace(/\s+/g, "-")}`).join(" ")}` : "";
  if (kind === "markdown") {
    const description = oneLine(bookmark.description, 200);
    return `- ${linked}${description ? ` — ${description}` : ""}${tags}`;
  }
  const lines = [`- ${linked}${tags}`];
  const details: [string, string][] = [
    ["Saved", new Date(bookmark.addedAt).toISOString().slice(0, 10)],
    ["About", oneLine(bookmark.summary || bookmark.description, 400)],
    ["My note", oneLine(bookmark.note, 600)],
  ];
  if (bookmark.favorite) details.push(["Favorite", "yes"]);
  if (bookmark.archived) details.push(["Archived", "yes"]);
  for (const [label, value] of details) if (value) lines.push(`  - ${label}: ${value}`);
  return lines.join("\n");
}

/**
 * Builds the export. Folders come in alphabetical order with unfiled bookmarks last, and
 * bookmarks keep the order they were given in, which is the order the person sees.
 */
export function buildMarkdownExport(list: readonly Bookmark[], options: MarkdownOptions): MarkdownExport {
  const now = options.now ?? Date.now();
  const limit = options.kind === "context" ? (options.limit ?? CONTEXT_PACK_LIMIT) : Number.POSITIVE_INFINITY;
  const groups = new Map<string, Bookmark[]>();
  for (const bookmark of list) {
    const name = (bookmark.folderId && options.folderPath(bookmark.folderId)) || UNFILED;
    const group = groups.get(name);
    if (group) group.push(bookmark);
    else groups.set(name, [bookmark]);
  }
  const names = [...groups.keys()].sort((a, b) => {
    if (a === UNFILED) return 1;
    if (b === UNFILED) return -1;
    return a.localeCompare(b);
  });

  const date = new Date(now).toISOString().slice(0, 10);
  const header =
    options.kind === "context"
      ? [
          "# My saved bookmarks",
          "",
          `Exported from Bookmark Studio on ${date}. Each entry is a page I saved, with its folder, tags, a short description and any note I wrote. Use it to answer questions about what I have saved.`,
        ]
      : ["# Bookmarks", "", `Exported from Bookmark Studio on ${date}.`];

  const parts = [header.join("\n")];
  let size = parts[0].length;
  let included = 0;
  let full = false;
  for (const name of names) {
    if (full) break;
    const heading = `\n\n## ${name.replace(/\s+/g, " ")}\n`;
    const lines: string[] = [];
    let added = heading.length;
    for (const bookmark of groups.get(name)!) {
      const line = entry(bookmark, options.kind);
      if (size + added + line.length + 1 > limit) {
        full = true;
        break;
      }
      lines.push(line);
      added += line.length + 1;
      included += 1;
    }
    if (lines.length) {
      parts.push(heading + lines.join("\n"));
      size += added;
    }
  }
  if (included < list.length) {
    parts.push(
      `\n\n_This pack holds ${included.toLocaleString("en-US")} of ${list.length.toLocaleString("en-US")} bookmarks so it fits in a chat window. Export a folder or a search at a time for the rest._`,
    );
  }
  return { text: `${parts.join("")}\n`, included };
}

/** Every format the library can be exported in. */
export type ExportFormat = "html" | "json" | "csv" | MarkdownKind;

/** Each format's name as the activity log words it: "Exported 40 bookmarks as HTML". */
export const EXPORT_LABEL: Record<ExportFormat, string> = {
  html: "HTML",
  json: "JSON",
  csv: "CSV",
  markdown: "Markdown",
  context: "an AI context pack",
};
