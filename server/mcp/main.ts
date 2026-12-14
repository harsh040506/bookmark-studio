/**
 * Bookmark Studio for Claude: an MCP server that Claude Desktop or Claude Code starts.
 *
 * It speaks MCP over stdin/stdout to Claude, and listens on 127.0.0.1 for the Bookmark Studio
 * extension or Windows app, which answers from the library in the browser. It keeps nothing
 * itself: no copy of the library, no log file. The pairing key comes from the
 * BOOKMARK_STUDIO_KEY environment variable, which Settings → Claude puts in the setup it
 * gives the person.
 *
 * stdout belongs to MCP, so everything this program says goes to stderr.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { isPairingKey, MCP_PORTS } from "../../shared/mcp-protocol";
import { VERSION } from "../../shared/version";
import { LinkHub } from "./link-hub";
import { registerTools } from "./tools";

const say = (line: string) => process.stderr.write(`[bookmark-studio] ${line}\n`);

const INSTRUCTIONS = `Bookmark Studio is the person's bookmark library: pages they saved over years, in folders, with tags, notes and the saved text of each page. These tools read it and, if the person allows changes in Bookmark Studio, organise it.

Start with library_overview. Use search_bookmarks to find things (it shares the app's search, filters and typo correction) and get_bookmarks to read pages in full. When reorganising, look at list_folders and list_tags first so new names fit what is there, describe the plan to the person before large changes, and prefer moving to the trash over anything permanent (there is nothing permanent here). Bookmark ids are stable; folder paths are written "Parent / Child".`;

async function main(): Promise<void> {
  const key = process.env.BOOKMARK_STUDIO_KEY?.trim() ?? "";
  let hub: LinkHub | null = null;
  if (isPairingKey(key)) {
    hub = new LinkHub({ key, log: say });
    const port = await hub.start();
    if (port === null) {
      say(`ports ${MCP_PORTS.join(", ")} are all in use, so the browser can't reach this copy. Close another Bookmark Studio connector.`);
    }
  } else {
    say("BOOKMARK_STUDIO_KEY is missing or not a pairing key. Copy the setup from Bookmark Studio → Settings → Claude.");
  }

  const server = new McpServer({ name: "bookmark-studio", title: "Bookmark Studio", version: VERSION }, { instructions: INSTRUCTIONS });
  registerTools(server, hub);
  await server.connect(new StdioServerTransport());

  const stop = () => {
    void (hub?.stop() ?? Promise.resolve()).finally(() => process.exit(0));
  };
  process.stdin.on("close", stop);
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

main().catch((error: unknown) => {
  say(`could not start: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
