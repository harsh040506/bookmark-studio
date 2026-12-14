/**
 * Settings → Claude: connecting Claude Desktop or Claude Code to this library.
 *
 * Two places can answer Claude: the extension, whose switch and pairing key live in its own
 * storage where the service worker reads them (`src/ext/mcp-link.ts`), and the Windows app,
 * whose window reads them from its own storage (`src/lib/desktop-link.ts`). The setup shown
 * is everything the person pastes into Claude: which program runs the connector, where the
 * connector is, and the key, nothing else.
 */
import { useEffect, useMemo, useState } from "react";

import { LINK_SETTINGS_KEY, isPairingKey, newPairingKey, type LinkSettings, type LinkStatus } from "@shared/mcp-protocol";
import { confirm } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Check, OpenLink, Plug } from "@/components/icons";
import { IS_EXTENSION } from "@/lib/env";
import {
  desktopInfo,
  desktopLinkStatus,
  onDesktopLinkSettings,
  readDesktopLinkSettings,
  writeDesktopLinkSettings,
  type DesktopInfo,
} from "@/lib/desktop-link-store";
import { formatRelative } from "@/lib/library";
import { CodeLine, Heading, Note, Row, Toggle } from "./settings-atoms";

const CONNECTOR_FILE = "bookmark-studio-mcp.mjs";
const IS_WINDOWS = typeof navigator !== "undefined" && /windows/i.test(navigator.userAgent);
const IS_MAC = typeof navigator !== "undefined" && /mac os/i.test(navigator.userAgent);

/** Where the browser saves downloads by default, as a starting guess the person can correct. */
function guessPath(): string {
  if (IS_WINDOWS) return `C:\\Users\\YOU\\Downloads\\${CONNECTOR_FILE}`;
  if (IS_MAC) return `/Users/YOU/Downloads/${CONNECTOR_FILE}`;
  return `/home/YOU/Downloads/${CONNECTOR_FILE}`;
}

/**
 * The program that runs the connector. Node.js by default; the Windows app runs it with its
 * own program instead, told to act as Node, so nothing else needs installing.
 */
export interface ConnectorRunner {
  command: string;
  env?: Record<string, string>;
}

const NODE: ConnectorRunner = { command: "node" };

/** The Windows app's own executable as the connector's runner, set to behave as plain Node. */
export function appRunner(exePath: string): ConnectorRunner {
  return { command: exePath, env: { ELECTRON_RUN_AS_NODE: "1" } };
}

/** The `mcpServers` entry to paste into Claude Desktop's configuration file, as formatted JSON. */
export function desktopConfig(path: string, key: string, runner: ConnectorRunner = NODE): string {
  return JSON.stringify(
    {
      mcpServers: {
        "bookmark-studio": { command: runner.command, args: [path], env: { ...runner.env, BOOKMARK_STUDIO_KEY: key } },
      },
    },
    null,
    2,
  );
}

/** Quoted for the shell the person is likely using: PowerShell on Windows, a POSIX shell elsewhere. */
export function codeCommand(path: string, key: string, windows = IS_WINDOWS, runner: ConnectorRunner = NODE): string {
  const quote = (value: string) => (windows ? `"${value.replace(/"/g, '`"')}"` : `'${value.replace(/'/g, `'\\''`)}'`);
  const env = Object.entries({ ...runner.env, BOOKMARK_STUDIO_KEY: key })
    .map(([name, value]) => `--env ${name}=${value}`)
    .join(" ");
  const command = runner === NODE ? "node" : quote(runner.command);
  return `claude mcp add bookmark-studio --scope user ${env} -- ${command} ${quote(path)}`;
}

/** Where the switch and key are kept, and how to ask for the link's status. */
interface LinkBackend {
  read(): Promise<LinkSettings | null>;
  write(settings: LinkSettings): Promise<void>;
  subscribe(changed: () => void): () => void;
  status(): Promise<LinkStatus | undefined>;
}

function readExtensionSettings(stored: Partial<LinkSettings> | undefined): LinkSettings | null {
  if (!stored || !isPairingKey(stored.key)) return null;
  return { enabled: stored.enabled === true, key: stored.key, allowChanges: stored.allowChanges === true };
}

const extensionBackend: LinkBackend = {
  read: async () => readExtensionSettings((await chrome.storage.local.get(LINK_SETTINGS_KEY))[LINK_SETTINGS_KEY] as Partial<LinkSettings>),
  write: (settings) => chrome.storage.local.set({ [LINK_SETTINGS_KEY]: settings }),
  subscribe: (changed) => {
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "local" && LINK_SETTINGS_KEY in changes) changed();
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  },
  status: async () => (await chrome.runtime.sendMessage({ type: "claude-status" })) as LinkStatus | undefined,
};

const desktopBackend: LinkBackend = {
  read: async () => readDesktopLinkSettings(),
  write: async (settings) => writeDesktopLinkSettings(settings),
  subscribe: onDesktopLinkSettings,
  status: desktopLinkStatus,
};

/**
 * Settings → Claude for whichever host can answer Claude here: the Windows app or the extension.
 * On the website, which cannot host the connection, it points to those instead.
 */
export function ClaudeSettings() {
  const desktop = desktopInfo();
  if (desktop) return <LinkSettingsPanel backend={desktopBackend} desktop={desktop} />;
  if (!IS_EXTENSION) {
    return (
      <section>
        <Heading>Claude</Heading>
        <Note>
          <Plug />
          <div>
            <p className="font-medium">Connect Claude from the extension</p>
            <p>
              Claude reaches your library through the Bookmark Studio extension. Open the library from the extension's toolbar
              button (<b>Open library</b>) and come back to <b>Settings → Claude</b> there. Install the extension from{" "}
              <b>Settings → Connections</b> if you haven't yet. The Windows app can connect Claude too.
            </p>
          </div>
        </Note>
      </section>
    );
  }
  return <LinkSettingsPanel backend={extensionBackend} desktop={null} />;
}

function LinkSettingsPanel({ backend, desktop }: { backend: LinkBackend; desktop: DesktopInfo | null }) {
  const [settings, setSettings] = useState<LinkSettings | null>(null);
  const [status, setStatus] = useState<LinkStatus | null>(null);
  const [typedPath, setPath] = useState(guessPath);
  const path = desktop?.connectorPath ?? typedPath;
  const runner = useMemo(() => (desktop ? appRunner(desktop.exePath) : NODE), [desktop?.exePath]);
  const windows = desktop ? desktop.platform === "win32" : IS_WINDOWS;
  const where = desktop ? "This app" : "This browser";

  useEffect(() => {
    void backend.read().then(setSettings);
    const unsubscribe = backend.subscribe(() => void backend.read().then(setSettings));
    let stopped = false;
    const poll = async () => {
      try {
        const next = await backend.status();
        if (!stopped && next) setStatus(next);
      } catch {
        // The worker is starting; the next poll will reach it.
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 3000);
    return () => {
      stopped = true;
      clearInterval(timer);
      unsubscribe();
    };
  }, [backend]);

  const update = (change: Partial<LinkSettings>) => {
    const next: LinkSettings = { enabled: false, allowChanges: false, ...settings, key: settings?.key ?? newPairingKey(), ...change };
    setSettings(next);
    void backend.write(next);
  };

  const enabled = settings?.enabled ?? false;
  const key = settings?.key ?? "";
  const connected = (status?.connected.length ?? 0) > 0;
  const config = useMemo(() => desktopConfig(path, key, runner), [path, key, runner]);
  const command = useMemo(() => codeCommand(path, key, windows, runner), [path, key, windows, runner]);

  return (
    <section>
      <Heading>Claude</Heading>
      <p className="bs-settings-text">
        Let Claude, in Claude Desktop or Claude Code, search and read your bookmarks, and if you allow it, save, tag and tidy them.
        It talks to {desktop ? "this app" : "this browser"} directly on your computer. Nothing goes through a server, and nothing happens while Claude isn't
        asked.
      </p>

      <Toggle
        label="Let Claude use this library"
        hint="Claude can search your bookmarks and read their saved pages."
        checked={enabled}
        onChange={(value) => update({ enabled: value })}
      />
      <Toggle
        label="Allow changes"
        hint="Claude can also save pages, tag, move and rename, make folders and smart collections, and move bookmarks to the trash. Nothing is ever deleted outright, and every change is listed under Data → Recent activity."
        checked={settings?.allowChanges ?? false}
        onChange={(value) => update({ allowChanges: value })}
        disabled={!enabled}
      />

      {enabled ? (
        <>
          <Note tone={connected ? "success" : status?.problem ? "warning" : "neutral"}>
            {connected ? <Check /> : <Plug />}
            <div>
              <p className="font-medium">
                {connected ? "Connected to Claude" : status?.problem ? "Not connected" : "Waiting for Claude"}
              </p>
              <p>
                {connected
                  ? status?.lastCallAt
                    ? `Last used ${formatRelative(status.lastCallAt)}.`
                    : "Ask Claude about your bookmarks."
                  : (status?.problem ??
                    `Once Claude is set up below, open Claude Desktop or Claude Code. ${where} finds it within half a minute${desktop ? " while it's open" : ""}.`)}
              </p>
            </div>
          </Note>

          <Heading>Set up Claude</Heading>
          {desktop ? null : (
            <>
              <ol className="bs-steps">
                <li>
                  Install <a href="https://nodejs.org" target="_blank" rel="noreferrer">Node.js</a> 22 or newer if you don't have it.
                  Claude uses it to run the connector.
                </li>
                <li>
                  <a href={CONNECTOR_FILE} download={CONNECTOR_FILE}>
                    Download the connector
                  </a>{" "}
                  (one file) and keep it somewhere it won't be cleaned up.
                </li>
                <li>Say where you saved it:</li>
              </ol>
              <Row label="Connector file" hint="The full path, including the file name.">
                <Input value={typedPath} onChange={(event) => setPath(event.target.value)} aria-label="Connector file" className="w-72" />
              </Row>
            </>
          )}

          <p className="bs-settings-text">
            <b>Claude Desktop:</b> open <b>Settings → Developer → Edit Config</b>, replace the file's contents with this (or add the
            "bookmark-studio" entry to the servers already there), save, and restart Claude.
          </p>
          <CodeLine code={config} block />
          <p className="bs-settings-text">
            <b>Claude Code:</b> run this once in a terminal.
          </p>
          <CodeLine code={command} />

          <Row
            label="New pairing key"
            hint="Disconnects every Claude set up so far. Use it if you shared the setup by mistake, then set Claude up again."
          >
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                const ok = await confirm({
                  title: "Make a new pairing key?",
                  description: "Claude stops reaching this library until you paste the new setup into it.",
                  confirmLabel: "Make a new key",
                });
                if (ok) update({ key: newPairingKey() });
              }}
            >
              New key
            </Button>
          </Row>
          <p className="bs-settings-text">
            <a href="https://modelcontextprotocol.io/quickstart/user" target="_blank" rel="noreferrer">
              More about connecting Claude to local tools <OpenLink size={12} />
            </a>
          </p>
        </>
      ) : null}
    </section>
  );
}
