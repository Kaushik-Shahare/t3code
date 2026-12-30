import { STATIC_KEYBINDING_COMMANDS } from "@t3tools/contracts/keybindings";
import { describe, expect, it } from "vite-plus/test";

import { type FileDiffMetadata, parsePatchFiles } from "@pierre/diffs";

import { type DiffCursor, type DiffMove, diffRows, moveDiffCursor } from "./diffNavigator";
import { readTmuxReports, serverCommands, tmuxRequestTerminal, tmuxSessionName } from "./tmux";
import {
  DIFF_BINDINGS,
  matchVimKeys,
  PANEL_BINDINGS,
  PANEL_PAGE_BINDINGS,
  SUBAGENT_LIST_BINDINGS,
  TAB_BINDINGS,
  TYPING_BINDINGS,
  VIM_BINDINGS,
  VIM_GROUP_LABELS,
  vimContinuations,
  vimToken,
} from "./vimKeymap";

const key = (value: string, modifiers: Partial<KeyboardEvent> = {}) =>
  vimToken({ key: value, ctrlKey: false, altKey: false, metaKey: false, ...modifiers });

describe("vim keymap", () => {
  it("has no binding that another one hides", () => {
    for (const bindings of [
      VIM_BINDINGS,
      TYPING_BINDINGS,
      [...DIFF_BINDINGS, ...PANEL_BINDINGS],
      [...SUBAGENT_LIST_BINDINGS, ...PANEL_BINDINGS],
      [...PANEL_PAGE_BINDINGS, ...PANEL_BINDINGS],
    ]) {
      const keys = bindings.map((binding) => binding.keys);
      expect(new Set(keys).size).toBe(keys.length);
      for (const prefix of keys) {
        expect(keys.filter((other) => other.startsWith(`${prefix} `))).toEqual([]);
      }
    }
  });

  it("binds only commands T3 Code has, and names every leader group", () => {
    for (const { action } of VIM_BINDINGS) {
      if (action.type === "command") expect(STATIC_KEYBINDING_COMMANDS).toContain(action.command);
    }
    for (const { group, key: groupKey } of vimContinuations(["<Space>"])) {
      if (group) expect(VIM_GROUP_LABELS).toHaveProperty([`<Space> ${groupKey}`]);
    }
  });

  it("walks a leader sequence and rejects a wrong key", () => {
    expect(matchVimKeys(["<Space>"]).type).toBe("pending");
    expect(matchVimKeys(["<Space>", "g"]).type).toBe("pending");
    expect(matchVimKeys(["<Space>", "g", "p"])).toMatchObject({
      type: "match",
      binding: { action: { type: "navigate", to: "/pull-requests" } },
    });
    expect(matchVimKeys(["<Space>", "g", "q"]).type).toBe("none");
  });

  it("switches panel tabs with one bracket, which the chat keeps for two-key motions", () => {
    for (const bindings of [
      [...DIFF_BINDINGS, ...PANEL_BINDINGS, ...VIM_BINDINGS],
      [...SUBAGENT_LIST_BINDINGS, ...PANEL_BINDINGS, ...VIM_BINDINGS],
      [...TAB_BINDINGS, ...VIM_BINDINGS],
    ]) {
      expect(matchVimKeys(["]"], bindings)).toMatchObject({
        type: "match",
        binding: { action: { type: "panel", change: "next" } },
      });
    }
    expect(matchVimKeys(["]"]).type).toBe("pending");
  });

  it("leaves Cmd and Option chords and named keys to the app", () => {
    expect(key("k", { metaKey: true })).toBeNull();
    expect(key("b", { altKey: true })).toBeNull();
    expect(key("ArrowDown")).toBeNull();
    expect(key("Enter")).toBe("<CR>");
    expect(key("D", { ctrlKey: true })).toBe("<C-d>");
    expect(key(" ")).toBe("<Space>");
  });
});

describe("diff keys", () => {
  const patch = `--- a/x
+++ b/x
@@ -10,5 +10,5 @@
 ten
-old eleven
-old twelve
+new eleven
 thirteen
 fourteen
+new fifteen
`;
  const diff: FileDiffMetadata = parsePatchFiles(patch)[0]!.files[0]!;
  const files = [
    { fileKey: "a", path: "a", collapsed: false, rows: () => diffRows(diff, false) },
    { fileKey: "b", path: "b", collapsed: true, rows: () => diffRows(diff, false) },
    { fileKey: "c", path: "c", collapsed: false, rows: () => diffRows(diff, false) },
  ];
  const show = (cursor: DiffCursor | null) =>
    cursor && cursor.fileKey + (cursor.row ? cursor.row.side[0]! + cursor.row.line : "");
  const walk = (type: "line" | "change" | "file", direction: 1 | -1, steps: number) => {
    const move: DiffMove = { type, direction };
    let cursor = moveDiffCursor(files, null, { type: "end", direction: direction === 1 ? -1 : 1 });
    return Array.from({ length: steps }, () =>
      show((cursor = moveDiffCursor(files, cursor, move))),
    );
  };

  it("steps through headers and shown lines, across files", () => {
    expect(walk("line", 1, 10)).toEqual([
      "aa10",
      "ad11",
      "ad12",
      "aa11",
      "aa12",
      "aa13",
      "aa14",
      "b",
      "c",
      "ca10",
    ]);
    expect(walk("line", -1, 9)).toEqual([
      "ca13",
      "ca12",
      "ca11",
      "cd12",
      "cd11",
      "ca10",
      "c",
      "b",
      "aa14",
    ]);
  });

  it("stops at every change, at folded files, and at the ends", () => {
    expect(walk("change", 1, 6)).toEqual(["aa11", "aa14", "b", "ca11", "ca14", "ca14"]);
    expect(walk("file", -1, 4)).toEqual(["c", "b", "a", "a"]);
  });

  it("opens a removed line where its replacement is", () => {
    const fileLines = (split: boolean) =>
      diffRows(diff, split).map(({ side, line, fileLine }) => `${side[0]}${line}>${fileLine}`);
    expect(fileLines(false).slice(0, 4)).toEqual(["a10>10", "d11>11", "d12>11", "a11>11"]);
    expect(fileLines(true).slice(0, 4)).toEqual(["a10>10", "a11>11", "d12>11", "a12>12"]);
  });
});

describe("tmux workspace", () => {
  it("names a shell-safe session per thread and checkout", () => {
    const name = (worktreePath: string | null) =>
      tmuxSessionName({
        projectTitle: "$(rm -rf ~); `x` && 'y'",
        threadId: "0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b",
        worktreePath,
      });
    expect(name(null)).toMatch(/^t3-[a-z0-9-]+-2e3f4a5b$/);
    expect(name("/w/a $(b)")).toMatch(/^t3-[a-z0-9-]+-2e3f4a5b-[0-9a-f]{4}$/);
    expect(name("/w/a")).not.toBe(name("/w/b"));
  });

  it("carries paths beside the command line, within the server's environment limit", () => {
    const { env, input } = tmuxRequestTerminal("t3-app-1", { verb: "open", path: "/a'b $(c).ts" });
    expect(env.T3_ARGS).toBe("open\n/a'b $(c).ts\n0\n0");
    expect(input).not.toContain("$(c)");
    expect(env.T3_WORKSPACE.length).toBeLessThanOrEqual(8_192);
  });

  it("reads reports split anywhere across output chunks", () => {
    const output =
      "a\u001b]0;zsh\u0007\u001b]0;t3on|t3-app-1|4L|3=nvim=nvim=1 6=shell=zsh=0 \u0007b\u001b]0;t3off|t3-app-1\u0007";
    for (let split = 0; split <= output.length; split += 1) {
      const first = readTmuxReports(output.slice(0, split));
      const second = readTmuxReports(first.rest + output.slice(split));
      expect([...first.reports, ...second.reports]).toEqual([
        {
          type: "on",
          session: "t3-app-1",
          signal: "4L",
          windows: [
            { index: 3, name: "nvim", command: "nvim", active: true },
            { index: 6, name: "shell", command: "zsh", active: false },
          ],
        },
        { type: "off", session: "t3-app-1" },
      ]);
    }
  });

  it("starts servers in the logs window, not builds, tests or setup", () => {
    const script = (name: string, command: string, extra = {}) => ({
      name,
      command,
      runOnWorktreeCreate: false,
      ...extra,
    });
    expect(
      serverCommands([
        script("Backend", "go run ./cmd"),
        script("Site", "pnpm run dev"),
        script("Preview", "x", { previewUrl: "http://localhost:1" }),
        script("Test", "pnpm test:api"),
        script("Build", "pnpm build"),
        script("dev setup", "pnpm i", { runOnWorktreeCreate: true }),
      ]),
    ).toEqual(["go run ./cmd", "pnpm run dev", "x"]);
  });
});
