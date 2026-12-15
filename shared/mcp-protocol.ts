/**
 * How the Claude connector (server/mcp) and the extension talk.
 *
 * The library lives in the browser's IndexedDB, so Claude cannot read it from disk. The
 * connector is started by Claude Desktop or Claude Code and listens on 127.0.0.1; the
 * extension's service worker (or the Windows app's window) dials out to it and answers its
 * requests from the library. The browser opens the connection, never the other way round,
 * because an extension cannot listen.
 *
 * Both sides hold the same pairing key, which the person copies from the extension into
 * Claude's settings. Neither side ever sends it: each proves it knows the key by signing a
 * random challenge from the other (HMAC-SHA-256). A web page or another program on the
 * computer that opens the port learns nothing, and a program squatting on the port cannot
 * make the extension answer it.
 */

/**
 * Ports the connector tries in order, and the extension dials. More than one so Claude Desktop
 * and Claude Code can each run a connector at once; the extension serves every one it finds.
 */
export const MCP_PORTS = [41575, 41576, 41577] as const;

/** Bumped when a message changes shape, so an old extension and a new connector say so plainly. */
export const MCP_PROTOCOL = 1;

/** What each side signs, so one side's proof can never be replayed as the other's. */
export const proofText = (side: "connector" | "extension", nonce: string) => `bookmark-studio:${side}:${nonce}`;

/* ------------------------------------------------------------- messages */

/** Every message on the link, as JSON text frames. The handshake runs top to bottom. */
export type LinkMessage =
  /** Extension → connector, first message: "here is my challenge". */
  | { type: "hello"; protocol: number; nonce: string; client: "extension" | "desktop"; version: string }
  /** Connector → extension: proof over the extension's nonce, and its own challenge. */
  | { type: "challenge"; protocol: number; proof: string; nonce: string }
  /** Extension → connector: proof over the connector's nonce. */
  | { type: "auth"; proof: string; allowChanges: boolean }
  /** Connector → extension: the pairing is complete. */
  | { type: "ready" }
  /** Either side, before closing: why. Shown to the person. */
  | { type: "refused"; reason: string }
  | { type: "ping" }
  | { type: "pong" }
  /** Connector → extension. */
  | { type: "call"; id: number; op: OpName; args: unknown }
  /** Extension → connector. */
  | { type: "result"; id: number; ok: true; value: unknown }
  | { type: "result"; id: number; ok: false; error: string };

/** The operations the extension answers. Each is one MCP tool. */
export const READ_OPS = [
  "overview",
  "search",
  "get",
  "list_folders",
  "list_tags",
  "list_collections",
] as const;
/** The operations that change the library, refused unless the person allows changes. */
export const WRITE_OPS = [
  "save",
  "update",
  "create_folder",
  "rename_folder",
  "move_folder",
  "create_collection",
  "trash",
] as const;

/** One read-only operation name. */
export type ReadOp = (typeof READ_OPS)[number];
/** One operation name that changes the library. */
export type WriteOp = (typeof WRITE_OPS)[number];
/** Any operation the browser answers. */
export type OpName = ReadOp | WriteOp;

/** True for an operation that changes the library. */
export const isWriteOp = (op: string): op is WriteOp => (WRITE_OPS as readonly string[]).includes(op);
/** True for any known operation name; anything else is refused before it reaches the library. */
export const isOp = (op: string): op is OpName => (READ_OPS as readonly string[]).includes(op) || isWriteOp(op);

/** Largest message either side accepts. A page's full text is capped well below this. */
export const MAX_MESSAGE_BYTES = 4 * 1024 * 1024;

/** How long the connector waits for the browser before telling Claude it isn't there. */
export const CALL_TIMEOUT_MS = 30_000;

/* ------------------------------------------------------------- pairing */

/** Where the extension keeps the person's choices for the connection (`chrome.storage.local`). */
export const LINK_SETTINGS_KEY = "claude-link";

/** The connection settings stored under {@link LINK_SETTINGS_KEY}. */
export interface LinkSettings {
  /** The person switched the connection on. Off until they do. */
  enabled: boolean;
  /** The pairing key, shown once in Settings → Claude and copied into Claude's settings. */
  key: string;
  /** Let Claude save, tag, move and trash. Reading is always allowed once connected. */
  allowChanges: boolean;
}

/** How the connection is doing, for Settings → Claude to show. */
export interface LinkStatus {
  enabled: boolean;
  /** Connectors currently paired, by port. */
  connected: number[];
  /** The last thing that went wrong, in words for the person, or null. */
  problem: string | null;
  /** When the last request from Claude was answered. */
  lastCallAt: number | null;
}

/** 32 random bytes as hex: long enough that guessing is hopeless, short enough to paste. */
export function newPairingKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** A fresh 16-byte challenge as hex, one per handshake so no proof can be replayed. */
export function newNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** True for a well-formed pairing key: 64 lower-case hex characters, as `newPairingKey` makes. */
export const isPairingKey = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);

/** HMAC-SHA-256 of `text` under the pairing key, as hex. Web Crypto, so Node and browsers agree. */
export async function prove(key: string, text: string): Promise<string> {
  const encoder = new TextEncoder();
  const secret = await crypto.subtle.importKey("raw", encoder.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", secret, encoder.encode(text)));
  return Array.from(signature, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Compares two proofs without stopping at the first difference. */
export function sameProof(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return difference === 0;
}
