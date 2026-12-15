/**
 * The library's end of the Claude connection (see `shared/mcp-protocol.ts`), wherever it runs.
 *
 * Two hosts run it: the extension's service worker (`src/ext/mcp-link.ts`) and the Windows
 * app's window (`src/lib/desktop-link.ts`). Each supplies where the switch and pairing key
 * are kept and how often to dial; this module dials the connector's ports on 127.0.0.1,
 * proves the key and answers calls from the library. Nothing is dialled while it's off, and
 * nothing is ever dialled anywhere but this computer.
 */
import {
  CALL_TIMEOUT_MS,
  isOp,
  MAX_MESSAGE_BYTES,
  MCP_PORTS,
  MCP_PROTOCOL,
  newNonce,
  proofText,
  prove,
  sameProof,
  type LinkMessage,
  type LinkSettings,
  type LinkStatus,
} from "../../shared/mcp-protocol";
import type { HeadlessLibrary } from "./headless";
import { log } from "./log";
import { runOp } from "./mcp-ops";

const HANDSHAKE_MS = 10_000;

/** What a host supplies: its stored settings, and how it introduces itself in `hello`. */
export interface LinkHost {
  /** Read on every message, so switching off or a new key takes effect at once. */
  readSettings(): Promise<LinkSettings | null>;
  client: "extension" | "desktop";
  version: string;
}

interface Link {
  socket: WebSocket;
  ready: boolean;
}

/**
 * One library's connections to the local Claude connector, one socket per port in
 * `MCP_PORTS`. The host decides when to call `review()`; the class does the rest.
 * `open` is injectable so tests can hand it a fake socket.
 */
export class ClaudeLink {
  private readonly links = new Map<number, Link>();
  private problem: string | null = null;
  private lastCallAt: number | null = null;

  constructor(
    private readonly host: LinkHost,
    private readonly library: HeadlessLibrary,
    private readonly open: (url: string) => WebSocket = (url) => new WebSocket(url),
  ) {}

  /** The switch, the ports that finished pairing, the last problem and the last call time. */
  async status(): Promise<LinkStatus> {
    const settings = await this.host.readSettings();
    return {
      enabled: settings?.enabled ?? false,
      connected: [...this.links].filter(([, link]) => link.ready).map(([port]) => port),
      problem: this.problem,
      lastCallAt: this.lastCallAt,
    };
  }

  /** Hangs up every socket, paired or still handshaking. */
  closeAll(): void {
    for (const { socket } of this.links.values()) socket.close();
    this.links.clear();
  }

  /** A new key or switching off ends every pairing made with the old settings. */
  settingsChanged(): Promise<boolean> {
    this.closeAll();
    this.problem = null;
    return this.review();
  }

  /** Dials every port not already connected, or hangs up when switched off. True while on. */
  async review(): Promise<boolean> {
    const settings = await this.host.readSettings();
    if (!settings?.enabled) {
      this.closeAll();
      return false;
    }
    for (const port of MCP_PORTS) if (!this.links.has(port)) this.dial(port);
    return true;
  }

  private dial(port: number): void {
    let socket: WebSocket;
    try {
      socket = this.open(`ws://127.0.0.1:${port}`);
    } catch {
      return;
    }
    const link: Link = { socket, ready: false };
    this.links.set(port, link);
    const nonce = newNonce();
    const giveUp = setTimeout(() => {
      if (!link.ready) socket.close();
    }, HANDSHAKE_MS);

    socket.addEventListener("open", () => {
      send(socket, { type: "hello", protocol: MCP_PROTOCOL, nonce, client: this.host.client, version: this.host.version });
    });

    socket.addEventListener("close", () => {
      clearTimeout(giveUp);
      if (this.links.get(port) === link) this.links.delete(port);
    });

    socket.addEventListener("message", (event: MessageEvent) => {
      if (typeof event.data !== "string" || event.data.length > MAX_MESSAGE_BYTES) return;
      let message: LinkMessage;
      try {
        message = JSON.parse(event.data) as LinkMessage;
      } catch {
        return;
      }
      void this.handle(port, link, nonce, message).catch((error: unknown) => {
        log.warn("claude link: message failed", { error: String(error) });
      });
    });
  }

  private async handle(port: number, link: Link, nonce: string, message: LinkMessage): Promise<void> {
    const { socket } = link;
    const settings = await this.host.readSettings();
    if (!settings?.enabled) {
      socket.close();
      return;
    }
    const app = this.host.client === "desktop" ? "the app" : "this extension";

    if (message.type === "challenge" && !link.ready) {
      if (message.protocol !== MCP_PROTOCOL) {
        this.problem =
          message.protocol > MCP_PROTOCOL
            ? `The Claude connector is newer than ${app}. Update Bookmark Studio.`
            : `The Claude connector is older than ${app}. Set it up again from Settings → Claude.`;
        send(socket, { type: "refused", reason: this.problem });
        socket.close();
        return;
      }
      const expected = await prove(settings.key, proofText("connector", nonce));
      if (!sameProof(message.proof, expected)) {
        this.problem = "A Claude connector answered, but its pairing key doesn't match. Copy the setup from Settings → Claude again.";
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
      this.problem = null;
      log.info("claude link: paired", { port });
      return;
    }

    if (message.type === "refused") {
      this.problem = String(message.reason).slice(0, 300);
      socket.close();
      return;
    }

    if (!link.ready) return;

    if (message.type === "ping") {
      send(socket, { type: "pong" });
      return;
    }

    if (message.type === "call" && Number.isInteger(message.id)) {
      if (!isOp(message.op)) {
        send(socket, { type: "result", id: message.id, ok: false, error: "Unknown operation." });
        return;
      }
      this.lastCallAt = Date.now();
      try {
        const value = await withTimeout(runOp({ library: this.library, allowChanges: settings.allowChanges }, message.op, message.args));
        send(socket, { type: "result", id: message.id, ok: true, value });
      } catch (error) {
        send(socket, { type: "result", id: message.id, ok: false, error: error instanceof Error ? error.message : String(error) });
      }
    }
  }
}

function send(socket: WebSocket, message: LinkMessage): void {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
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
