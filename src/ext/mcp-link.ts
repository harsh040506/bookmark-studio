/**
 * The extension's end of the Claude connection (see `shared/mcp-protocol.ts`).
 *
 * When the person switches it on in Settings → Claude, the service worker dials the
 * connector's ports on 127.0.0.1 and answers its requests from the library. Nothing is dialled
 * while it's off, and nothing is ever dialled anywhere but this computer.
 *
 * Chrome keeps a service worker alive while a WebSocket is busy, and the connector pings every
 * 20 seconds for that reason. An alarm every half minute re-dials when Claude has been started
 * since, or when the browser stopped the worker anyway (Firefox does that more readily).
 */
import {
  CALL_TIMEOUT_MS,
  isOp,
  LINK_SETTINGS_KEY,
  MAX_MESSAGE_BYTES,
  MCP_PORTS,
  MCP_PROTOCOL,
  newNonce,
  isPairingKey,
  proofText,
  prove,
  sameProof,
  type LinkMessage,
  type LinkSettings,
  type LinkStatus,
} from "../../shared/mcp-protocol";
import type { HeadlessLibrary } from "../lib/headless";
import { log } from "../lib/log";
import { runOp } from "../lib/mcp-ops";

const ALARM = "claude-link";
const HANDSHAKE_MS = 10_000;

interface Link {
  socket: WebSocket;
  ready: boolean;
}

const links = new Map<number, Link>();
let problem: string | null = null;
let lastCallAt: number | null = null;
let library: HeadlessLibrary | null = null;

export async function readLinkSettings(): Promise<LinkSettings | null> {
  try {
    const stored = (await chrome.storage.local.get(LINK_SETTINGS_KEY))[LINK_SETTINGS_KEY] as Partial<LinkSettings> | undefined;
    if (!stored || !isPairingKey(stored.key)) return null;
    return { enabled: stored.enabled === true, key: stored.key, allowChanges: stored.allowChanges === true };
  } catch {
    return null;
  }
}

export async function linkStatus(): Promise<LinkStatus> {
  const settings = await readLinkSettings();
  return {
    enabled: settings?.enabled ?? false,
    connected: [...links].filter(([, link]) => link.ready).map(([port]) => port),
    problem,
    lastCallAt,
  };
}

function send(socket: WebSocket, message: LinkMessage): void {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function closeAll(): void {
  for (const { socket } of links.values()) socket.close();
  links.clear();
}

function dial(port: number): void {
  let socket: WebSocket;
  try {
    socket = new WebSocket(`ws://127.0.0.1:${port}`);
  } catch {
    return;
  }
  const link: Link = { socket, ready: false };
  links.set(port, link);
  const nonce = newNonce();
  const giveUp = setTimeout(() => {
    if (!link.ready) socket.close();
  }, HANDSHAKE_MS);

  socket.addEventListener("open", () => {
    send(socket, { type: "hello", protocol: MCP_PROTOCOL, nonce, client: "extension", version: chrome.runtime.getManifest().version });
  });

  socket.addEventListener("close", () => {
    clearTimeout(giveUp);
    if (links.get(port) === link) links.delete(port);
  });

  socket.addEventListener("message", (event) => {
    if (typeof event.data !== "string" || event.data.length > MAX_MESSAGE_BYTES) return;
    let message: LinkMessage;
    try {
      message = JSON.parse(event.data) as LinkMessage;
    } catch {
      return;
    }
    void handle(port, link, nonce, message).catch((error: unknown) => {
      log.warn("claude link: message failed", { error: String(error) });
    });
  });
}

async function handle(port: number, link: Link, nonce: string, message: LinkMessage): Promise<void> {
  const { socket } = link;
  // Read every time: the person may have switched it off or changed the key since dialling.
  const settings = await readLinkSettings();
  if (!settings?.enabled) {
    socket.close();
    return;
  }

  if (message.type === "challenge" && !link.ready) {
    if (message.protocol !== MCP_PROTOCOL) {
      problem =
        message.protocol > MCP_PROTOCOL
          ? "The Claude connector is newer than this extension. Update the extension."
          : "The Claude connector is older than this extension. Download it again from Settings → Claude.";
      send(socket, { type: "refused", reason: problem });
      socket.close();
      return;
    }
    const expected = await prove(settings.key, proofText("connector", nonce));
    if (!sameProof(message.proof, expected)) {
      problem = "A Claude connector answered, but its pairing key doesn't match. Copy the setup from Settings → Claude again.";
      send(socket, { type: "refused", reason: "The pairing key doesn't match the one in Bookmark Studio." });
      socket.close();
      return;
    }
    send(socket, {
      type: "auth",
      proof: await prove(settings.key, proofText("extension", message.nonce)),
      allowChanges: settings.allowChanges,
    });
    return;
  }

  if (message.type === "ready" && !link.ready) {
    link.ready = true;
    problem = null;
    log.info("claude link: paired", { port });
    return;
  }

  if (message.type === "refused") {
    problem = String(message.reason).slice(0, 300);
    socket.close();
    return;
  }

  if (!link.ready) return;

  if (message.type === "ping") {
    send(socket, { type: "pong" });
    return;
  }

  if (message.type === "call" && Number.isInteger(message.id)) {
    if (!library || !isOp(message.op)) {
      send(socket, { type: "result", id: message.id, ok: false, error: "Unknown operation." });
      return;
    }
    lastCallAt = Date.now();
    try {
      const value = await withTimeout(runOp({ library, allowChanges: settings.allowChanges }, message.op, message.args));
      send(socket, { type: "result", id: message.id, ok: true, value });
    } catch (error) {
      send(socket, { type: "result", id: message.id, ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  }
}

function withTimeout<T>(work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("The library took too long to answer.")), CALL_TIMEOUT_MS - 2000);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** Dials every port not already connected, or hangs up everything when switched off. */
export async function reviewLink(): Promise<void> {
  const settings = await readLinkSettings();
  if (!settings?.enabled) {
    closeAll();
    void chrome.alarms?.clear(ALARM);
    return;
  }
  void chrome.alarms?.create(ALARM, { periodInMinutes: 0.5 });
  for (const port of MCP_PORTS) if (!links.has(port)) dial(port);
}

/** Registers the listeners. Must run at the top level of the worker so events wake it. */
export function installLink(headless: HeadlessLibrary): void {
  library = headless;
  chrome.alarms?.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM) void reviewLink();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !(LINK_SETTINGS_KEY in changes)) return;
    // A new key or switching off ends every pairing made with the old settings.
    closeAll();
    problem = null;
    void reviewLink();
  });
  void reviewLink();
}
