import { describe, expect, it } from "vitest";
import { appRunner, codeCommand, desktopConfig } from "../claude-settings";

const KEY = "a".repeat(64);

describe("the setup Settings → Claude hands out", () => {
  it("is valid JSON for Claude Desktop, with Windows backslashes kept", () => {
    const config = JSON.parse(desktopConfig("C:\\Users\\Ana\\Documents\\bookmark-studio-mcp.mjs", KEY));
    expect(config.mcpServers["bookmark-studio"]).toEqual({
      command: "node",
      args: ["C:\\Users\\Ana\\Documents\\bookmark-studio-mcp.mjs"],
      env: { BOOKMARK_STUDIO_KEY: KEY },
    });
  });

  it("quotes the path for the shell, spaces and quotes included", () => {
    expect(codeCommand("/Users/ana/My Files/it's.mjs", KEY, false)).toBe(
      `claude mcp add bookmark-studio --scope user --env BOOKMARK_STUDIO_KEY=${KEY} -- node '/Users/ana/My Files/it'\\''s.mjs'`,
    );
    expect(codeCommand("C:\\My Files\\c.mjs", KEY, true)).toBe(
      `claude mcp add bookmark-studio --scope user --env BOOKMARK_STUDIO_KEY=${KEY} -- node "C:\\My Files\\c.mjs"`,
    );
  });

  it("runs the connector on the Windows app's own program, with no Node.js needed", () => {
    const exe = "C:\\Users\\Ana\\AppData\\Local\\Programs\\Bookmark Studio\\Bookmark Studio.exe";
    const connector = "C:\\Users\\Ana\\AppData\\Local\\Programs\\Bookmark Studio\\resources\\mcp\\bookmark-studio-mcp.mjs";
    const config = JSON.parse(desktopConfig(connector, KEY, appRunner(exe)));
    expect(config.mcpServers["bookmark-studio"]).toEqual({
      command: exe,
      args: [connector],
      env: { ELECTRON_RUN_AS_NODE: "1", BOOKMARK_STUDIO_KEY: KEY },
    });
    expect(codeCommand(connector, KEY, true, appRunner(exe))).toBe(
      `claude mcp add bookmark-studio --scope user --env ELECTRON_RUN_AS_NODE=1 --env BOOKMARK_STUDIO_KEY=${KEY} -- "${exe}" "${connector}"`,
    );
  });
});
