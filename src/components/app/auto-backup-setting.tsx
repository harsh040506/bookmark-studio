/**
 * Settings → Data: the automatic backup switch, and in the Windows app a way to find the
 * files it writes, since a backup nobody can locate is no use on the day it is needed.
 */
import { useEffect, useState } from "react";
import { Folder } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { desktopBackups } from "../../lib/auto-backup";
import { Row, Toggle } from "./settings-atoms";

/** The backup switch, with the Windows app's last backup time and an Open folder button. */
export function AutoBackupSetting({ enabled, onChange }: { enabled: boolean; onChange: (value: boolean) => void }) {
  const desktop = desktopBackups();
  const [latestAt, setLatestAt] = useState<number | null>(null);

  useEffect(() => {
    if (!desktop) return;
    let live = true;
    desktop
      .status()
      .then((status) => live && setLatestAt(status?.latestAt ?? null))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [desktop]);

  return (
    <>
      <Toggle
        label="Automatic backups"
        hint={
          desktop
            ? "Once a day, a backup file goes to Documents › Bookmark Studio backups. The last seven are kept, and any of them restores through Import."
            : "Once a month, if you haven't made a backup, you'll be offered one. A browser can't save files on its own, so the Windows app is the way to get daily backups."
        }
        checked={enabled}
        onChange={onChange}
      />
      {desktop ? (
        <Row
          label="Backup files"
          hint={latestAt ? `Last saved ${new Date(latestAt).toLocaleString()}.` : "None saved yet. The first is written a minute after the app opens."}
        >
          <Button size="sm" variant="outline" onClick={() => void desktop.open()}>
            <Folder /> Open folder
          </Button>
        </Row>
      ) : null}
    </>
  );
}
