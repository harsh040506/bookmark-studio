/**
 * The popup's pure parts, kept apart from the DOM so they can be tested.
 */
import { parseTagText } from "../lib/headless";

/**
 * Folders whose path contains every typed word, best first.
 *
 * A popup has no room for the app's folder picker, and a library can hold thousands of
 * folders, so this filters as the person types and shows at most `limit`. A folder whose
 * own name starts with the text ranks above one that only matches further up its path.
 */
export function matchFolders<T extends { id: string; path: string }>(folders: T[], typed: string, limit: number): T[] {
  const words = typed.toLowerCase().split(/[\s/]+/).filter(Boolean);
  if (!words.length) return folders.slice(0, limit);
  const scored: { folder: T; score: number }[] = [];
  for (const folder of folders) {
    const path = folder.path.toLowerCase();
    if (!words.every((word) => path.includes(word))) continue;
    const cut = path.lastIndexOf(" / ");
    const name = cut === -1 ? path : path.slice(cut + 3);
    const first = words[0];
    const score = (name.startsWith(first) ? 0 : name.includes(first) ? 1 : 2) * 1000 + path.length;
    scored.push({ folder, score });
  }
  scored.sort((a, b) => a.score - b.score);
  return scored.slice(0, limit).map((entry) => entry.folder);
}

/** The tags typed so far, cleaned the way they will be saved. */
export function splitTagText(text: string): string[] {
  return parseTagText(text);
}
