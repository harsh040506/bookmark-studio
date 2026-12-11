/**
 * The toolbar popup: save the current tab with a folder, tags and a note, or every tab in
 * the window at once. It reads and writes nothing itself; the service worker does both
 * (`quick-save.ts`), so a popup closed mid-save cannot leave half a write behind.
 */
import { matchFolders, splitTagText } from "./popup-logic";
import type { PopupContext, PopupRequest } from "./quick-save";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const form = $<HTMLFormElement>("form");
const titleInput = $<HTMLInputElement>("title");
const folderInput = $<HTMLInputElement>("folder");
const folderList = $<HTMLUListElement>("folder-list");
const tagsInput = $<HTMLInputElement>("tags");
const noteInput = $<HTMLTextAreaElement>("note");
const status = $<HTMLSpanElement>("status");
const saveButton = $<HTMLButtonElement>("save");
const tabsButton = $<HTMLButtonElement>("tabs");
const tabsStatus = $<HTMLSpanElement>("tabs-status");

async function ask<T>(request: PopupRequest): Promise<T> {
  const reply = (await chrome.runtime.sendMessage({ type: "popup", request })) as
    | { ok: true; result: T }
    | { ok: false; error: string }
    | undefined;
  if (!reply) throw new Error("Bookmark Studio didn't answer. Try again.");
  if (!reply.ok) throw new Error(reply.error);
  return reply.result;
}

function say(target: HTMLElement, message: string, tone: "good" | "bad" | "" = ""): void {
  target.textContent = message;
  target.className = `status ${tone}`;
}

let context: PopupContext | null = null;
let folderId: string | null = null;
let highlighted = -1;
/** Typing highlights the best match rather than "No folder", so Enter picks what was typed. */
const FIRST_MATCH = -2;
let shown: { id: string | null; path: string }[] = [];

function chooseFolder(id: string | null): void {
  folderId = id;
  folderInput.value = id ? (context?.folders.find((folder) => folder.id === id)?.path ?? "") : "";
  closeFolders();
}

function closeFolders(): void {
  folderList.hidden = true;
  folderInput.setAttribute("aria-expanded", "false");
  highlighted = -1;
}

function renderFolders(): void {
  if (!context) return;
  shown = [{ id: null, path: "No folder" }, ...matchFolders(context.folders, folderInput.value, 50)];
  if (highlighted === FIRST_MATCH) highlighted = shown.length > 1 ? 1 : 0;
  folderList.replaceChildren(
    ...shown.map((folder, position) => {
      const item = document.createElement("li");
      item.setAttribute("role", "option");
      item.id = `folder-${position}`;
      item.textContent = folder.path;
      item.setAttribute("aria-selected", String(position === highlighted));
      // mousedown, not click: a click would blur the input and close the list first.
      item.addEventListener("mousedown", (event) => {
        event.preventDefault();
        chooseFolder(folder.id);
      });
      return item;
    }),
  );
  folderList.hidden = false;
  folderInput.setAttribute("aria-expanded", "true");
}

folderInput.addEventListener("focus", () => {
  folderInput.select();
  renderFolders();
});
folderInput.addEventListener("input", () => {
  highlighted = FIRST_MATCH;
  renderFolders();
});
folderInput.addEventListener("blur", () => {
  // Typed text that is not a folder goes back to the folder that is actually chosen.
  setTimeout(() => {
    if (document.activeElement !== folderInput) chooseFolder(folderId);
  }, 100);
});
folderInput.addEventListener("keydown", (event) => {
  if (folderList.hidden) return;
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    const step = event.key === "ArrowDown" ? 1 : -1;
    highlighted = Math.max(0, Math.min(shown.length - 1, highlighted + step));
    renderFolders();
    document.getElementById(`folder-${highlighted}`)?.scrollIntoView({ block: "nearest" });
  } else if (event.key === "Enter" && highlighted >= 0) {
    event.preventDefault();
    chooseFolder(shown[highlighted]?.id ?? null);
  } else if (event.key === "Escape") {
    event.preventDefault();
    chooseFolder(folderId);
  }
});

function renderTagChips(): void {
  const chips = $<HTMLDivElement>("tag-chips");
  const typed = new Set(splitTagText(tagsInput.value));
  chips.replaceChildren(
    ...(context?.tags ?? [])
      .filter((tag) => !typed.has(tag))
      .slice(0, 8)
      .map((tag) => {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "chip";
        chip.textContent = tag;
        chip.addEventListener("click", () => {
          const current = splitTagText(tagsInput.value);
          tagsInput.value = [...current, tag].join(", ");
          renderTagChips();
        });
        return chip;
      }),
  );
}
tagsInput.addEventListener("input", renderTagChips);

form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!context) return;
  saveButton.disabled = true;
  say(status, "Saving…");
  const fields = { title: titleInput.value, folderId, tags: tagsInput.value, note: noteInput.value };
  const request: PopupRequest = context.existing
    ? { op: "update", id: context.existing.id, ...fields }
    : { op: "save", url: context.url, ...fields };
  ask<{ created?: boolean }>(request)
    .then((result) => {
      say(status, context?.existing ? "Updated" : result.created === false ? "Already saved" : "Saved", "good");
      setTimeout(() => window.close(), 700);
    })
    .catch((error: unknown) => {
      saveButton.disabled = false;
      say(status, error instanceof Error ? error.message : "Could not save", "bad");
    });
});

// Ctrl or Cmd + Enter saves from anywhere, including the note.
document.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !form.hidden) {
    event.preventDefault();
    form.requestSubmit();
  }
});

$<HTMLButtonElement>("open").addEventListener("click", () => {
  void ask({ op: "open-app" }).then(
    () => window.close(),
    (error: unknown) => say(status, error instanceof Error ? error.message : "Could not open the library", "bad"),
  );
});

tabsButton.addEventListener("click", () => {
  tabsButton.disabled = true;
  say(tabsStatus, "Saving tabs…");
  ask<{ folderName: string; saved: number; skipped: number }>({ op: "save-tabs" })
    .then(({ folderName, saved, skipped }) => {
      const extra = skipped ? `, ${skipped} already saved` : "";
      say(tabsStatus, `Saved ${saved} tab${saved === 1 ? "" : "s"} to “${folderName}”${extra}`, "good");
    })
    .catch((error: unknown) => {
      tabsButton.disabled = false;
      say(tabsStatus, error instanceof Error ? error.message : "Could not save the tabs", "bad");
    });
});

function formatDate(at: number): string {
  return new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/** The shortcuts the person actually has, which they may have changed in the browser. */
async function showShortcuts(): Promise<void> {
  try {
    const commands = await chrome.commands.getAll();
    const key = (name: string) => commands.find((command) => command.name === name)?.shortcut;
    const save = key("save-page");
    const open = key("open-app");
    const parts = [save && `${save} saves without this window`, open && `${open} opens the library`].filter(Boolean);
    $<HTMLElement>("keys").textContent = parts.length ? parts.join(" · ") : "Set shortcuts in your browser's extension shortcuts page";
  } catch {
    // Firefox before 137 can't list them; the default text stays.
  }
}

async function start(): Promise<void> {
  void showShortcuts();
  try {
    context = await ask<PopupContext>({ op: "context" });
  } catch (error) {
    $<HTMLElement>("loading").textContent = error instanceof Error ? error.message : "Could not reach the library.";
    return;
  }
  $<HTMLElement>("loading").hidden = true;
  tabsButton.disabled = context.tabCount === 0;
  tabsButton.textContent = context.tabCount
    ? `Save all ${context.tabCount} tab${context.tabCount === 1 ? "" : "s"} into a new folder`
    : "No tabs here can be saved";
  if (!context.savable) {
    $<HTMLElement>("unsavable").hidden = false;
    return;
  }
  form.hidden = false;
  $<HTMLElement>("url").textContent = context.url;
  $<HTMLElement>("url").title = context.url;
  const existing = context.existing;
  if (existing) {
    const banner = $<HTMLElement>("existing");
    banner.hidden = false;
    banner.textContent = `Already in your library, saved ${formatDate(existing.addedAt)}. Changes here update it.`;
    titleInput.value = existing.title;
    tagsInput.value = existing.tags.join(", ");
    noteInput.value = existing.note ?? "";
    chooseFolder(existing.folderId);
    saveButton.textContent = "Update";
  } else {
    titleInput.value = context.title;
  }
  renderTagChips();
  titleInput.focus();
  titleInput.select();
}

void start();
