import { describe, expect, it } from "vitest";
import { codeCommand, desktopConfig } from "../claude-settings";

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
});
