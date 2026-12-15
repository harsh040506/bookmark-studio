/**
 * The connector's end of the link to the browser (see `shared/mcp-protocol.ts`).
 *
 * Listens on 127.0.0.1 only, on the first free port of `MCP_PORTS`, and accepts a connection
 * only from a browser extension's own pages (the Origin header, which a web page cannot set)
 * that then proves it holds the pairing key.
 */
import { WebSocketServer, type WebSocket } from "ws";

import {
  CALL_TIMEOUT_MS,
  MAX_MESSAGE_BYTES,
  MCP_PORTS,
  MCP_PROTOCOL,
  newNonce,
  proofText,
  prove,
  sameProof,
  type LinkMessage,
  type OpName,
} from "../../shared/mcp-protocol";

const PING_MS = 20_000;
/** How long a request waits for the browser to dial in before saying it isn't there. */
const WAIT_FOR_BROWSER_MS = 35_000;

/** Browser extension pages, and the Windows app's own window. */
const ALLOWED_ORIGIN = /^(chrome-extension|moz-extension|bookmark-studio):\/\/[a-z0-9.-]+\/?$/i;

/**
 * Thrown by `call` when no paired browser turns up in time. The message is the reason the
 * last browser was refused, or empty when none tried.
 */
export class NotConnectedError extends Error {}

interface Peer {
  socket: WebSocket;
  ready: boolean;
  allowChanges: boolean;
  client: string;
  readyAt: number;
}

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: NodeJS.Timeout };

/** `key` is the pairing key; `ports` and `log` default to `MCP_PORTS` and silence. */
export interface HubOptions {
  key: string;
  ports?: readonly number[];
  log?: (line: string) => void;
}

/**
 * The WebSocket server the browser dials into. It pairs each connection through the
 * challenge and proof in `shared/mcp-protocol.ts`, then forwards tool calls to the most
 * recently paired page and hands back its answers.
 */
export class LinkHub {
  private server: WebSocketServer | null = null;
  private readonly peers = new Set<Peer>();
  private readonly pending = new Map<number, Pending>();
  private readonly waiting = new Set<() => void>();
  private nextId = 1;
  private pinger: NodeJS.Timeout | null = null;
  port: number | null = null;
  /** Why the last browser was turned away, for the error Claude shows. */
  lastRefusal: string | null = null;

  constructor(private readonly options: HubOptions) {}

  private log(line: string): void {
    this.options.log?.(line);
  }

  /** Opens the first free port. Resolves to the port, or null when all are taken. */
  async start(): Promise<number | null> {
    for (const port of this.options.ports ?? MCP_PORTS) {
      const server = await listen(port);
      if (!server) continue;
      this.server = server;
      this.port = port;
      server.on("connection", (socket) => this.accept(socket));
      this.pinger = setInterval(() => this.ping(), PING_MS);
      this.pinger.unref();
      this.log(`listening on 127.0.0.1:${port}`);
      return port;
    }
    return null;
  }

  async stop(): Promise<void> {
    if (this.pinger) clearInterval(this.pinger);
    for (const peer of this.peers) peer.socket.close();
    this.peers.clear();
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
    this.server = null;
  }

  /** Whether a browser is paired right now. */
  connected(): boolean {
    return [...this.peers].some((peer) => peer.ready);
  }

  /** Whether the paired browser lets Claude make changes. */
  allowsChanges(): boolean {
    return this.choose()?.allowChanges ?? false;
  }

  private choose(): Peer | null {
    let best: Peer | null = null;
    for (const peer of this.peers) {
      if (!peer.ready) continue;
      // The most recently paired one: a browser that restarted leaves its old socket behind.
      if (!best || peer.readyAt > best.readyAt) best = peer;
    }
    return best;
  }

  private waitForPeer(ms: number): Promise<Peer | null> {
    const now = this.choose();
    if (now) return Promise.resolve(now);
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.waiting.delete(done);
        resolve(this.choose());
      };
      const timer = setTimeout(done, ms);
      this.waiting.add(done);
    });
  }

  /** Sends one operation to the browser and returns its answer. */
  async call(op: OpName, args: unknown, waitMs = WAIT_FOR_BROWSER_MS): Promise<unknown> {
    const peer = await this.waitForPeer(waitMs);
    if (!peer) throw new NotConnectedError(this.lastRefusal ?? "");
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("The browser did not answer in time."));
      }, CALL_TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer });
      peer.socket.send(JSON.stringify({ type: "call", id, op, args } satisfies LinkMessage));
    });
  }

  private ping(): void {
    for (const peer of this.peers) if (peer.ready) peer.socket.send(JSON.stringify({ type: "ping" } satisfies LinkMessage));
  }

  /**
   * Runs the handshake for one connection: hello, challenge, proof. Results are accepted
   * only once the peer has proved it holds the key, and an unpaired socket is closed
   * after ten seconds.
   */
  private accept(socket: WebSocket): void {
    const peer: Peer = { socket, ready: false, allowChanges: false, client: "unknown", readyAt: 0 };
    this.peers.add(peer);
    let serverNonce = "";
    const giveUp = setTimeout(() => {
      if (!peer.ready) socket.close();
    }, 10_000);

    const send = (message: LinkMessage) => socket.send(JSON.stringify(message));
    const refuse = (reason: string) => {
      this.lastRefusal = reason;
      this.log(`refused a connection: ${reason}`);
      send({ type: "refused", reason });
      socket.close();
    };

    socket.on("close", () => {
      clearTimeout(giveUp);
      this.peers.delete(peer);
    });

    socket.on("message", (data, isBinary) => {
      if (isBinary) return;
      let message: LinkMessage;
      try {
        message = JSON.parse(data.toString()) as LinkMessage;
      } catch {
        return;
      }
      void (async () => {
        if (message.type === "hello" && !serverNonce) {
          if (message.protocol !== MCP_PROTOCOL) {
            refuse(
              message.protocol > MCP_PROTOCOL
                ? "This Claude connector is older than the extension. Download it again from Settings → Claude."
                : "The extension is older than this Claude connector. Update the extension.",
            );
            return;
          }
          peer.client = message.client === "desktop" ? "desktop" : "extension";
          serverNonce = newNonce();
          send({
            type: "challenge",
            protocol: MCP_PROTOCOL,
            proof: await prove(this.options.key, proofText("connector", String(message.nonce))),
            nonce: serverNonce,
          });
          return;
        }
        if (message.type === "auth" && serverNonce && !peer.ready) {
          const expected = await prove(this.options.key, proofText("extension", serverNonce));
          if (!sameProof(message.proof, expected)) {
            refuse("The pairing key in Bookmark Studio doesn't match the one Claude was set up with.");
            return;
          }
          peer.ready = true;
          peer.readyAt = Date.now();
          peer.allowChanges = message.allowChanges === true;
          this.lastRefusal = null;
          clearTimeout(giveUp);
          send({ type: "ready" });
          this.log(`paired with the ${peer.client}`);
          for (const wake of [...this.waiting]) wake();
          return;
        }
        if (message.type === "refused") {
          this.lastRefusal = String(message.reason).slice(0, 300);
          return;
        }
        if (message.type === "result" && peer.ready) {
          const waiting = this.pending.get(message.id);
          if (!waiting) return;
          this.pending.delete(message.id);
          clearTimeout(waiting.timer);
          if (message.ok) waiting.resolve(message.value);
          else waiting.reject(new Error(message.error));
        }
      })();
    });
  }
}

/** Binds one port, accepting only allowed origins. Resolves to null if the port is taken. */
function listen(port: number): Promise<WebSocketServer | null> {
  return new Promise((resolve) => {
    const server = new WebSocketServer({
      host: "127.0.0.1",
      port,
      maxPayload: MAX_MESSAGE_BYTES,
      verifyClient: ({ origin }: { origin?: string }) => typeof origin === "string" && ALLOWED_ORIGIN.test(origin),
    });
    server.once("listening", () => resolve(server));
    server.once("error", () => {
      server.close();
      resolve(null);
    });
  });
}
