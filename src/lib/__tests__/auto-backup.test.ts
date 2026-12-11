import { describe, expect, it } from "vitest";
import {
  desktopBackupDue,
  markBackedUp,
  markReminded,
  readReminderState,
  REMIND_AFTER,
  REMIND_AGAIN_AFTER,
  reminderDue,
} from "../auto-backup";

class MemoryStorage {
  private values = new Map<string, string>();
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
}

const now = Date.UTC(2026, 11, 11);
const day = 24 * 60 * 60 * 1000;

describe("automatic backups", () => {
  it("backs up the Windows app once a day", () => {
    expect(desktopBackupDue(null, now)).toBe(true);
    expect(desktopBackupDue(now - day + 1, now)).toBe(false);
    expect(desktopBackupDue(now - day, now)).toBe(true);
  });

  it("leaves small or new libraries alone", () => {
    expect(reminderDue({ size: 10, lastBackupAt: null, lastReminderAt: null, firstSeenAt: 0 }, now)).toBe(false);
    expect(reminderDue({ size: 500, lastBackupAt: null, lastReminderAt: null, firstSeenAt: now - day }, now)).toBe(false);
  });

  it("reminds after a month without a backup, then waits a week", () => {
    const base = { size: 500, lastBackupAt: now - REMIND_AFTER, firstSeenAt: 0 };
    expect(reminderDue({ ...base, lastReminderAt: null }, now)).toBe(true);
    expect(reminderDue({ ...base, lastReminderAt: now - REMIND_AGAIN_AFTER + 1 }, now)).toBe(false);
    expect(reminderDue({ ...base, lastReminderAt: now - REMIND_AGAIN_AFTER }, now)).toBe(true);
    expect(reminderDue({ ...base, lastBackupAt: now - day, lastReminderAt: null }, now)).toBe(false);
  });

  it("remembers backups and reminders in local storage", () => {
    const storage = new MemoryStorage() as unknown as Storage;
    expect(readReminderState(40, now, storage)).toEqual({ size: 40, lastBackupAt: null, lastReminderAt: null, firstSeenAt: now });
    markBackedUp(now + 1, storage);
    markReminded(now + 2, storage);
    expect(readReminderState(40, now + 5, storage)).toEqual({ size: 40, lastBackupAt: now + 1, lastReminderAt: now + 2, firstSeenAt: now });
  });
});
