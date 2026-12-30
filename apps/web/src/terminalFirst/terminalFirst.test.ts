import { STATIC_KEYBINDING_COMMANDS } from "@t3tools/contracts/keybindings";
import { describe, expect, it } from "vite-plus/test";

import { type DiffCursor, moveDiffCursor } from "./diffNavigator";
import { readTmuxReports, serverCommands, tmuxRequestTerminal, tmuxSessionName } from "./tmux";
import {
  DIFF_BINDINGS,
  matchVimKeys,
  PANEL_BINDINGS,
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
    for (const bindings of [VIM_BINDINGS, TYPING_BINDINGS, [...DIFF_BINDINGS, ...PANEL_BINDINGS]]) {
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
  const changes = (...lines: number[]) =>
    lines.map((line) => ({ line, side: "additions" as const }));
  const files = [
    { fileKey: "a", path: "a", collapsed: false, changes: changes(3, 9) },
    { fileKey: "b", path: "b", collapsed: true, changes: changes(1) },
    { fileKey: "c", path: "c", collapsed: false, changes: changes(5) },
  ];
  const walk = (type: "file" | "change", direction: 1 | -1, steps: number) => {
    const stops: string[] = [];
    let cursor: DiffCursor | null =
      direction === 1 ? { fileKey: "a", change: -1 } : { fileKey: "c", change: 0 };
    for (let step = 0; step < steps; step += 1) {
      cursor = moveDiffCursor(files, cursor, { type, direction });
      stops.push(`${cursor?.fileKey}${cursor?.change}`);
    }
    return stops;
  };

  it("stops at every change, and at the ends", () => {
    expect(walk("change", 1, 5)).toEqual(["a0", "a1", "b-1", "c0", "c0"]);
    expect(walk("change", -1, 4)).toEqual(["b-1", "a1", "a0", "a0"]);
  });

  it("goes back to a file's own header before the file above", () => {
    expect(walk("file", 1, 3)).toEqual(["b-1", "c-1", "c-1"]);
    expect(walk("file", -1, 4)).toEqual(["c-1", "b-1", "a-1", "a-1"]);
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
