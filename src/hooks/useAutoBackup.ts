/**
 * Runs automatic backups while the app is open: a daily file in the Windows app, a monthly
 * offer in a browser. See `lib/auto-backup.ts` for why the two differ.
 */
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import type { Board, Bookmark, Folder, ImportBatch } from "../../shared/types";
import { desktopBackupDue, desktopBackups, markBackedUp, markReminded, readReminderState, reminderDue } from "../lib/auto-backup";
import { serializeBackup } from "../lib/backup";
import { log } from "../lib/log";

interface BackupSource {
  enabled: boolean;
  ready: boolean;
  bookmarks: Bookmark[];
  folders: Folder[];
  boards: Board[];
  imports: ImportBatch[];
  backUpNow: () => void;
}

/** Long enough after launch that the backup never competes with opening the library. */
const FIRST_CHECK_AFTER = 60_000;
const CHECK_EVERY = 60 * 60_000;

/**
 * Checks a minute after the library is ready, then hourly in the Windows app. In a browser
 * the monthly reminder is weighed once per page load, so a dismissed toast stays away for
 * the rest of the visit.
 */
export function useAutoBackup(source: BackupSource): void {
  const latest = useRef(source);
  latest.current = source;

  useEffect(() => {
    if (!source.enabled || !source.ready) return;
    const desktop = desktopBackups();
    let warned = false;
    let reminded = false;

    const check = async () => {
      const { bookmarks, folders, boards, imports, backUpNow } = latest.current;
      const kept = bookmarks.filter((bookmark) => !bookmark.trashedAt);
      const now = Date.now();
      if (desktop) {
        if (!kept.length) return;
        try {
          const status = await desktop.status();
          if (!status || !desktopBackupDue(status.latestAt, now)) return;
          await desktop.write(serializeBackup({ folders, boards, imports, bookmarks: kept, now }));
          markBackedUp(now);
        } catch (error) {
          log.warn("backup.auto-failed", { error: String(error) });
          if (!warned) {
            warned = true;
            toast.error("Today's backup could not be saved", {
              description: "Check that Documents has free space. Settings → Data can make one by hand.",
            });
          }
        }
        return;
      }
      if (reminded) return;
      reminded = true;
      if (!reminderDue(readReminderState(kept.length, now), now)) return;
      markReminded(now);
      toast("Your library hasn't been backed up for a while", {
        description: "A backup file keeps your tags, notes and boards safe if this browser's data is cleared.",
        duration: 20_000,
        action: { label: "Back up now", onClick: backUpNow },
      });
    };

    const first = window.setTimeout(() => void check(), FIRST_CHECK_AFTER);
    const every = desktop ? window.setInterval(() => void check(), CHECK_EVERY) : undefined;
    return () => {
      window.clearTimeout(first);
      if (every !== undefined) window.clearInterval(every);
    };
  }, [source.enabled, source.ready]);
}
