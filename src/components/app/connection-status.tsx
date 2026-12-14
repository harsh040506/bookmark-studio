/**
 * The sidebar's footer: how this copy of the app reaches the web, in one line, plus Import.
 *
 * Having nothing to fetch pages with is not an error (import, search, organise and export all
 * still work), so the line says plainly what is missing and never shows it as a warning.
 */
import { Chrome, Import, Plug, Server, Spinner } from "@/components/icons";
import { Hint } from "@/components/ui/tooltip";
import { requestBridgeAccess } from "@/lib/bridge";
import { BROWSER_NAME, IS_DESKTOP } from "@/lib/env";
import { needsPageAccess, requestPageAccess, type RuntimeState } from "@/lib/runtime";
import { cn } from "@/lib/utils";

/**
 * The Import button, any permission prompts still waiting, and a status line that opens
 * Settings → Connections. While background work is queued it shows that count instead.
 */
export function ConnectionStatus({
  runtime,
  busy,
  onOpen,
  onImport,
}: {
  runtime: RuntimeState;
  /** Background items still to process, or 0. */
  busy: number;
  onOpen: () => void;
  onImport: () => void;
}) {
  const { label, icon, tone } = describe(runtime);
  return (
    <>
      <button type="button" className="btn btn-ghost btn-sm w-full justify-start" onClick={onImport}>
        <Import /> Import bookmarks…
      </button>
      {needsPageAccess(runtime) ? (
        <button type="button" className="btn btn-primary btn-sm w-full justify-start" onClick={() => void requestPageAccess()}>
          <Plug /> Allow reading pages…
        </button>
      ) : null}
      {runtime.extensionNeedsApproval ? (
        <button type="button" className="btn btn-primary btn-sm w-full justify-start" onClick={() => void requestBridgeAccess().catch(() => undefined)}>
          <Plug /> Allow this site in the extension…
        </button>
      ) : null}
      <Hint label="How this app reaches the web — Settings → Connections" side="top">
        <button
          type="button"
          className={cn("bs-conn", `is-${tone}`)}
          onClick={onOpen}
          aria-label={`${busy ? `Filling in ${busy.toLocaleString()} items` : label}. Open connection settings.`}
        >
          <span className="bs-conn-dot" aria-hidden />
          {busy ? <Spinner size={14} className="animate-spin" /> : icon}
          <span className="bs-conn-label">{busy ? `Filling in ${busy.toLocaleString()}…` : label}</span>
        </button>
      </Hint>
    </>
  );
}

function describe(runtime: RuntimeState): { label: string; icon: React.ReactNode; tone: "on" | "off" } {
  if (needsPageAccess(runtime)) return { label: "Waiting for permission to read pages", icon: <Plug size={14} />, tone: "off" };
  switch (runtime.net) {
    case "extension":
      return { label: `Synced with ${BROWSER_NAME}`, icon: <Chrome size={14} />, tone: "on" };
    case "bridge":
      return { label: "Extension connected", icon: <Plug size={14} />, tone: "on" };
    case "server":
      // The Windows app carries its own server; "local server" would read as something to start.
      return { label: IS_DESKTOP ? "Previews and link checks on" : "Local server connected", icon: <Server size={14} />, tone: "on" };
    default:
      if (runtime.extensionNeedsApproval) return { label: "Extension found · not allowed yet", icon: <Plug size={14} />, tone: "off" };
      // Not "Offline": the network is fine, the page just has nothing to fetch previews with.
      return {
        label: typeof navigator !== "undefined" && !navigator.onLine ? "No network · library still works" : "Add the extension for previews",
        icon: <Plug size={14} />,
        tone: "off",
      };
  }
}
