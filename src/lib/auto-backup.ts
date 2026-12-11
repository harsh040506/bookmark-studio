/**
 * Automatic backups: when one is due, and where it goes.
 *
 * The Windows app can write a file without asking, so it keeps a dated backup in Documents
 * once a day. A browser tab cannot write to disk on its own, so there the same setting
 * becomes a reminder: once a library is big enough to be worth losing sleep over and no
 * full backup has been made for a month, the app offers one, and then leaves the person
 * alone for a week whatever they choose.
 */
const DAY = 24 * 60 * 60 * 1000;

export const DESKTOP_BACKUP_EVERY = DAY;
export const REMIND_AFTER = 30 * DAY;
export const REMIND_AGAIN_AFTER = 7 * DAY;
/** Below this a library is quick to rebuild, and a reminder would only be noise. */
export const REMIND_FROM_SIZE = 25;

const LAST_BACKUP_KEY = "bookmark-studio:last-backup-at";
const LAST_REMINDER_KEY = "bookmark-studio:last-backup-reminder-at";
const FIRST_SEEN_KEY = "bookmark-studio:first-seen-at";

export interface DesktopBackups {
  status(): Promise<{ folder: string; latestAt: number | null } | null>;
  write(text: string): Promise<string>;
  open(): Promise<void>;
}

/** The Windows app's backup folder, or null in a browser. */
export function desktopBackups(): DesktopBackups | null {
  const bridge = (globalThis as { bookmarkStudioDesktop?: { backups?: Partial<DesktopBackups> } }).bookmarkStudioDesktop?.backups;
  return bridge && typeof bridge.status === "function" && typeof bridge.write === "function" && typeof bridge.open === "function"
    ? (bridge as DesktopBackups)
    : null;
}

export function desktopBackupDue(latestAt: number | null, now: number): boolean {
  return latestAt === null || now - latestAt >= DESKTOP_BACKUP_EVERY;
}

export interface ReminderState {
  size: number;
  lastBackupAt: number | null;
  lastReminderAt: number | null;
  firstSeenAt: number;
}

/**
 * Whether to offer a backup now. A library that has never been backed up is measured from
 * the day this browser first opened the app, so a brand-new library is not nagged on day one.
 */
export function reminderDue(state: ReminderState, now: number): boolean {
  if (state.size < REMIND_FROM_SIZE) return false;
  if (state.lastReminderAt !== null && now - state.lastReminderAt < REMIND_AGAIN_AFTER) return false;
  const since = state.lastBackupAt ?? state.firstSeenAt;
  return now - since >= REMIND_AFTER;
}

function readTime(storage: Storage | undefined, key: string): number | null {
  try {
    const value = Number(storage?.getItem(key));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

function writeTime(storage: Storage | undefined, key: string, at: number): void {
  try {
    storage?.setItem(key, String(at));
  } catch {
    // Storage that refuses a write only means the reminder may come again; nothing is lost.
  }
}

export function readReminderState(size: number, now: number, storage: Storage | undefined = globalThis.localStorage): ReminderState {
  let firstSeenAt = readTime(storage, FIRST_SEEN_KEY);
  if (firstSeenAt === null) {
    firstSeenAt = now;
    writeTime(storage, FIRST_SEEN_KEY, now);
  }
  return {
    size,
    lastBackupAt: readTime(storage, LAST_BACKUP_KEY),
    lastReminderAt: readTime(storage, LAST_REMINDER_KEY),
    firstSeenAt,
  };
}

export function markBackedUp(at = Date.now(), storage: Storage | undefined = globalThis.localStorage): void {
  writeTime(storage, LAST_BACKUP_KEY, at);
}

export function markReminded(at = Date.now(), storage: Storage | undefined = globalThis.localStorage): void {
  writeTime(storage, LAST_REMINDER_KEY, at);
}
