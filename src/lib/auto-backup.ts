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

/** How often the Windows app writes a dated backup file. */
export const DESKTOP_BACKUP_EVERY = DAY;
/** How long a browser library may go without a full backup before the app offers one. */
export const REMIND_AFTER = 30 * DAY;
/** Quiet period after a reminder, whether the person took the backup or dismissed it. */
export const REMIND_AGAIN_AFTER = 7 * DAY;
/** Below this a library is quick to rebuild, and a reminder would only be noise. */
export const REMIND_FROM_SIZE = 25;

const LAST_BACKUP_KEY = "bookmark-studio:last-backup-at";
const LAST_REMINDER_KEY = "bookmark-studio:last-backup-reminder-at";
const FIRST_SEEN_KEY = "bookmark-studio:first-seen-at";

/**
 * The backup calls the Windows app's preload script exposes on
 * `globalThis.bookmarkStudioDesktop.backups`. `write` returns the path of the file it made.
 */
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

/** Whether the Windows app should write today's backup; true when none exists yet. */
export function desktopBackupDue(latestAt: number | null, now: number): boolean {
  return latestAt === null || now - latestAt >= DESKTOP_BACKUP_EVERY;
}

/** Everything `reminderDue` needs, gathered so the decision itself stays pure and testable. */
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

/**
 * Reads the reminder timestamps from local storage, recording the first-seen time on the
 * first call so a fresh library starts its month from today.
 */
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

/** Records a completed full backup, which resets the reminder clock. */
export function markBackedUp(at = Date.now(), storage: Storage | undefined = globalThis.localStorage): void {
  writeTime(storage, LAST_BACKUP_KEY, at);
}

/** Records that a reminder was shown, starting the quiet period. */
export function markReminded(at = Date.now(), storage: Storage | undefined = globalThis.localStorage): void {
  writeTime(storage, LAST_REMINDER_KEY, at);
}
