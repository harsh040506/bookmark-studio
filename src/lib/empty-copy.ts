/**
 * The words an empty page shows, worked out from where the person is and what is filtering
 * the view. Pure, so every case can be tested without rendering anything.
 */
import type { FormatFacet } from "../../shared/types";
import type { Scope } from "./engine";
import type { Route } from "./router";

/** What an empty page says, and which way out it offers. */
export interface EmptyCopy {
  title: string;
  description: string;
  /** `add` offers a new link, `everything` clears the format and quick filters, `none` offers nothing. */
  action: "add" | "everything" | "none";
}

const FORMAT_NOUN: Record<Exclude<FormatFacet, "all">, { one: string; many: string }> = {
  links: { one: "a link", many: "links" },
  images: { one: "an image", many: "images" },
  videos: { one: "a video", many: "videos" },
  notes: { one: "a note", many: "notes" },
};

/**
 * Each built-in view says why it is empty in its own terms. A folder can be filled by moving
 * bookmarks into it, but "move some in from the grid" makes no sense for Favourites or
 * Rediscover, which fill themselves.
 */
const SCOPE_COPY: Partial<Record<Scope, EmptyCopy>> = {
  favorites: {
    title: "No favourites yet",
    description: "Choose Add to favourites in a bookmark's menu or its panel, or select it and press F.",
    action: "none",
  },
  archived: {
    title: "Nothing archived",
    description: "Archived bookmarks leave your views but stay searchable. Select one and choose Archive, or press A.",
    action: "none",
  },
  untagged: {
    title: "Everything has a tag",
    description: "Every bookmark in the library carries at least one tag.",
    action: "none",
  },
  recent: {
    title: "Nothing added lately",
    description: "Bookmarks you add or import appear here first.",
    action: "add",
  },
  rediscover: {
    title: "Nothing forgotten",
    description: "Bookmarks saved more than three months ago that you have never opened appear here.",
    action: "none",
  },
  cleanup: {
    title: "Nothing to clean up",
    description: "No duplicates or look-alike pictures were found.",
    action: "none",
  },
};

const PLACE: EmptyCopy = {
  title: "Nothing here yet",
  description: "This place has no bookmarks in it. Move some in from the grid, or add one.",
  action: "add",
};

const VIEW: EmptyCopy = {
  title: "Nothing here yet",
  description: "No bookmark fits this view at the moment.",
  action: "none",
};

/**
 * The copy for an empty page that is not a search, the trash or a missing place (those have
 * their own). A format or a quick filter wins over the place, because it is the reason the
 * page is empty even when the place itself has bookmarks.
 */
export function emptyCopy(route: Route, format: FormatFacet, filtersOn: boolean): EmptyCopy {
  if (format !== "all") {
    return {
      title: `No ${FORMAT_NOUN[format].many} here`,
      description: filtersOn
        ? `Nothing here is ${FORMAT_NOUN[format].one} with these filters on.`
        : `Nothing here is ${FORMAT_NOUN[format].one}.`,
      action: "everything",
    };
  }
  if (filtersOn) {
    return { title: "Nothing matches these filters", description: "Clear the filters to see everything here again.", action: "everything" };
  }
  if (route.kind === "scope") return SCOPE_COPY[route.scope] ?? (route.scope === "all" ? PLACE : VIEW);
  if (route.kind === "folder" || route.kind === "board") return PLACE;
  return VIEW;
}
