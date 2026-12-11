/**
 * Claude, the connector and the browser end to end, in one process: a real MCP client, the
 * real connector on a test port, and a stand-in for the extension that pairs over a real
 * WebSocket and answers from a real (fake-indexeddb) library with the extension's own code.
 */
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";

import {
  MCP_PROTOCOL,
  isOp,
  newNonce,
  newPairingKey,
  proofText,
  prove,
  sameProof,
  type LinkMessage,
} from "../../shared/mcp-protocol";
import { LinkHub } from "../mcp/link-hub";
import { NOT_CONNECTED, NO_KEY, registerTools } from "../mcp/tools";

type Headless = typeof import("../../src/lib/headless");
type Ops = typeof import("../../src/lib/mcp-ops");

let port = 51_575;
let headless: Headless;
let ops: Ops;
const cleanup: (() => Promise<void> | void)[] = [];

beforeEach(async () => {
  vi.resetModules();
  globalThis.indexedDB = new IDBFactory();
  headless = await import("../../src/lib/headless");
  ops = await import("../../src/lib/mcp-ops");
  port += 1;
});

afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
});

interface FakeBrowser {
  library: InstanceType<Headless["HeadlessLibrary"]>;
  paired: Promise<boolean>;
  close: () => void;
}

/** Dials the connector the way `src/ext/mcp-link.ts` does and answers its calls. */
function fakeBrowser(key: string, options: { allowChanges?: boolean; origin?: string } = {}): FakeBrowser {
  const library = new headless.HeadlessLibrary();
  const socket = new WebSocket(`ws://127.0.0.1:${port}`, { origin: options.origin ?? "chrome-extension://abcdefghijklmnop" });
  const nonce = newNonce();
  let ready = false;
  const paired = new Promise<boolean>((resolve) => {
    socket.on("error", () => resolve(false));
    socket.on("close", () => resolve(ready));
    socket.on("open", () =>
      socket.send(JSON.stringify({ type: "hello", protocol: MCP_PROTOCOL, nonce, client: "extension", version: "test" } satisfies LinkMessage)),
    );
    socket.on("message", async (data) => {
      const message = JSON.parse(String(data)) as LinkMessage;
      if (message.type === "challenge") {
        if (!sameProof(message.proof, await prove(key, proofText("connector", nonce)))) {
          socket.close();
          return;
        }
        socket.send(
          JSON.stringify({
            type: "auth",
            proof: await prove(key, proofText("extension", message.nonce)),
            allowChanges: options.allowChanges ?? true,
          } satisfies LinkMessage),
        );
      } else if (message.type === "ready") {
        ready = true;
        resolve(true);
      } else if (message.type === "call" && isOp(message.op)) {
        try {
          const value = await ops.runOp({ library, allowChanges: options.allowChanges ?? true }, message.op, message.args);
          socket.send(JSON.stringify({ type: "result", id: message.id, ok: true, value } satisfies LinkMessage));
        } catch (error) {
          socket.send(JSON.stringify({ type: "result", id: message.id, ok: false, error: (error as Error).message } satisfies LinkMessage));
        }
      }
    });
  });
  cleanup.push(() => socket.close());
  return { library, paired, close: () => socket.close() };
}

async function connector(key: string | null) {
  let hub: LinkHub | null = null;
  if (key) {
    hub = new LinkHub({ key, ports: [port] });
    expect(await hub.start()).toBe(port);
    const started = hub;
    cleanup.push(() => started.stop());
  }
  const server = new McpServer({ name: "bookmark-studio", version: "test" });
  registerTools(server, hub);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(clientSide);
  cleanup.push(() => client.close());
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
    const raw = result.content[0].text;
    return { error: result.isError === true, raw, value: result.isError ? null : JSON.parse(raw) };
  };
  return { hub, client, call };
}

describe("the Claude connector", () => {
  it("lists its tools, marking which only read", async () => {
    const { client } = await connector(newPairingKey());
    const { tools } = await client.listTools();
    const names = tools.map((tool) => tool.name).sort();
    expect(names).toEqual(
      [
        "create_folder",
        "create_smart_collection",
        "get_bookmarks",
        "library_overview",
        "list_folders",
        "list_smart_collections",
        "list_tags",
        "move_folder",
        "move_to_trash",
        "rename_folder",
        "save_bookmark",
        "search_bookmarks",
        "update_bookmarks",
      ].sort(),
    );
    expect(tools.find((tool) => tool.name === "search_bookmarks")?.annotations?.readOnlyHint).toBe(true);
    expect(tools.find((tool) => tool.name === "move_to_trash")?.annotations?.destructiveHint).toBe(true);
  });

  it("reads, saves and organises through a paired browser", async () => {
    const key = newPairingKey();
    const { call } = await connector(key);
    const browser = fakeBrowser(key);
    expect(await browser.paired).toBe(true);

    const saved = await call("save_bookmark", { url: "https://example.com/typography", title: "Typography basics", tags: ["design"] });
    expect(saved.value.created).toBe(true);
    const id = saved.value.bookmark.id as string;
    await call("save_bookmark", { url: "https://example.org/garden", title: "Garden planning" });

    const found = await call("search_bookmarks", { query: "typography" });
    expect(found.value.total).toBe(1);
    expect(found.value.items[0]).toMatchObject({ id, title: "Typography basics", tags: ["design"], site: "example.com" });

    const folder = await call("create_folder", { name: "Reading" });
    await call("update_bookmarks", { ids: [id], folder_id: folder.value.id, add_tags: ["type"], note: "for the talk" });
    const read = await call("get_bookmarks", { ids: [id] });
    expect(read.value.items[0]).toMatchObject({ folder: "Reading", tags: ["design", "type"], note: "for the talk" });

    const overview = await call("library_overview");
    expect(overview.value.bookmarks).toBe(2);
    expect(overview.value.top_tags[0]).toEqual({ name: "design", count: 1 });

    await call("move_to_trash", { ids: [id] });
    expect((await call("search_bookmarks", { query: "typography" })).value.total).toBe(0);
    expect((await call("search_bookmarks", { scope: "trash" })).value.total).toBe(1);
    await call("update_bookmarks", { ids: [id], restore_from_trash: true });
    expect((await call("search_bookmarks", { query: "typography" })).value.total).toBe(1);

    // What Claude did is in the library itself, where the app will show it.
    const stored = await browser.library.get(id);
    expect(stored?.folderId).toBe(folder.value.id);
  });

  it("only reads when the person hasn't allowed changes", async () => {
    const key = newPairingKey();
    const { call } = await connector(key);
    expect(await fakeBrowser(key, { allowChanges: false }).paired).toBe(true);
    expect((await call("library_overview")).error).toBe(false);
    const refused = await call("save_bookmark", { url: "https://example.com" });
    expect(refused.error).toBe(true);
    expect(refused.raw).toMatch(/read-only/);
  });

  it("refuses a browser with the wrong key, and a web page", async () => {
    const key = newPairingKey();
    const { hub } = await connector(key);
    expect(await fakeBrowser(newPairingKey()).paired).toBe(false);
    expect(await fakeBrowser(key, { origin: "https://evil.example" }).paired).toBe(false);
    expect(hub?.connected()).toBe(false);
  });

  it("says plainly when no browser is connected or no key was given", async () => {
    const { hub, call } = await connector(newPairingKey());
    vi.spyOn(hub as LinkHub, "call").mockImplementation((op, args) => LinkHub.prototype.call.call(hub, op, args, 50));
    const missing = await call("library_overview");
    expect(missing.error).toBe(true);
    expect(missing.raw).toContain(NOT_CONNECTED);

    const unkeyed = await connector(null);
    expect((await unkeyed.call("library_overview")).raw).toBe(NO_KEY);
  });
});
