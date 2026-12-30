import script from "./workspace.sh?raw";

/** tmux reserves `.` and `:` in session names; the rest is kept shell-safe. */
function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24)
    .replace(/-+$/, "");
}

/**
 * One stable session per thread and checkout, so reopening it, or attaching from iTerm2 or SSH,
 * finds it. A draft that gets its worktree later gets a new session there.
 */
export function tmuxSessionName(input: {
  readonly projectTitle: string;
  readonly threadId: string;
  readonly worktreePath: string | null;
}): string {
  const project = slug(input.projectTitle) || "project";
  const thread = input.threadId.replace(/[^a-zA-Z0-9]/g, "").slice(-8) || "thread";
  const checkout = input.worktreePath ? `-${contentHash(input.worktreePath).slice(-4)}` : "";
  return `t3-${project}-${thread}${checkout}`;
}

function contentHash(text: string): string {
  let hash = 0xcbf29ce484222325n;
  for (const char of text) {
    hash = ((hash ^ BigInt(char.codePointAt(0)!)) * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return hash.toString(16).padStart(16, "0");
}

/** Named by content, so a new frontend never runs an old copy. */
const SCRIPT_FILE = `$HOME/.cache/t3-workspace/${contentHash(script)}.sh`;

/**
 * Typed into the thread's fresh shell. A leading space keeps it out of history where the shell
 * allows it. Without the script on this host it asks for it (`t3need`) and waits. No outer
 * `exec`: detaching returns to a prompt.
 */
export function tmuxAttachInput(session: string): string {
  const steps = [
    `F="${SCRIPT_FILE}"`,
    `command -v tmux >/dev/null 2>&1 || { echo "tmux is not installed on this machine, so this is a plain shell."; exit; }`,
    `[ -f "$F" ] || printf "\\033]0;t3need|${session}\\007"`,
    `i=0; while [ ! -f "$F" ] && [ $i -lt 200 ]; do sleep .1; i=$((i+1)); done`,
    `exec sh "$F" attach ${session}`,
  ];
  return ` sh -c '${steps.join("; ")}'\r`;
}

export type TmuxRequest =
  | { readonly verb: "install" }
  | { readonly verb: "win"; readonly index: number }
  | { readonly verb: "switch"; readonly from: string; readonly index: number }
  | { readonly verb: "logs"; readonly commands: readonly string[] }
  | {
      readonly verb: "open";
      readonly path: string;
      readonly line?: number | undefined;
      readonly column?: number | undefined;
    };

function requestLines(request: TmuxRequest): readonly string[] {
  switch (request.verb) {
    case "install":
      return [];
    case "win":
      return [String(request.index)];
    case "switch":
      return [request.from, String(request.index)];
    case "logs":
      return request.commands.map((command) => command.replace(/\s*\n\s*/g, " "));
    case "open":
      return [request.path, String(request.line ?? 0), String(request.column ?? 0)];
  }
}

/** What a one-off terminal on the host needs to carry out a request: its environment and input. */
export function tmuxRequestTerminal(session: string, request: TmuxRequest) {
  const steps = [
    `F="${SCRIPT_FILE}"`,
    `mkdir -p "\${F%/*}"`,
    `[ -f "$F" ] || { printf %s "$T3_WORKSPACE" >"$F.$$" && mv "$F.$$" "$F"; }`,
    ...(request.verb === "install" ? [] : [`sh "$F" do ${session}`]),
  ];
  return {
    env: {
      T3_WORKSPACE: script,
      T3_ARGS: [request.verb, ...requestLines(request)].join("\n"),
    },
    input: ` sh -c '${steps.join("; ")}'; exit\r`,
  };
}

const TMUX_KEYS = {
  "split-right": 530,
  "split-down": 531,
  "new-window": 532,
  "next-window": 533,
  "previous-window": 534,
  "ctrl-l": 535,
} as const;
export type TmuxKey = keyof typeof TMUX_KEYS;

/** Private key codes that only the script's tmux sessions are bound to. */
export const tmuxKeyInput = (key: TmuxKey) => `\u001b[5${TMUX_KEYS[key]}~`;
export const tmuxWindowInput = (index: number) => `\u001b[552${index}~`;

export interface TmuxWindow {
  readonly index: number;
  readonly name: string;
  readonly command: string;
  readonly active: boolean;
}

export type TmuxReport =
  | {
      readonly type: "on";
      readonly session: string;
      /** A counter and a letter that change when a key asks the app to act: L, R or C (chat). */
      readonly signal: string;
      readonly windows: readonly TmuxWindow[];
    }
  | { readonly type: "off" | "need"; readonly session: string };

const TITLE_START = "\u001b]0;";
const TITLE_END = /[\u0007\u001b]/;

function parseTitle(title: string): TmuxReport | null {
  const [kind, session, signal = "", windows = ""] = title.split("|");
  if (session === undefined) return null;
  if (kind === "t3off") return { type: "off", session };
  if (kind === "t3need") return { type: "need", session };
  if (kind !== "t3on") return null;
  return {
    type: "on",
    session,
    signal,
    windows: windows
      .split(" ")
      .filter((entry) => entry.length > 0)
      .map((entry) => {
        const [index, name = "", command = "", active] = entry.split("=");
        return { index: Number(index), name, command, active: active === "1" };
      }),
  };
}

/** Reads the script's window titles out of terminal output. `rest` goes in front of the next chunk. */
export function readTmuxReports(output: string): {
  readonly reports: readonly TmuxReport[];
  readonly rest: string;
} {
  const reports: TmuxReport[] = [];
  let from = 0;
  for (;;) {
    const start = output.indexOf(TITLE_START, from);
    if (start === -1) break;
    const body = output.slice(start + TITLE_START.length);
    const length = body.search(TITLE_END);
    // Other programs' unfinished titles are not worth holding on to.
    if (length === -1) return { reports, rest: body.length < 4_096 ? output.slice(start) : "" };
    const report = parseTitle(body.slice(0, length));
    if (report) reports.push(report);
    from = start + TITLE_START.length + length;
  }
  // The introducer itself can be split across two chunks.
  const partial = [3, 2, 1].find((size) => output.endsWith(TITLE_START.slice(0, size)));
  return { reports, rest: partial ? output.slice(-partial) : "" };
}

const SERVER_NAME =
  /\b(dev|start|serve|server|servers|watch|logs?|backend|frontend|api|web|worker)\b/i;
const SERVER_COMMAND = /(^|[\s:/])(dev|serve|start)(\s|:|$)|\bcompose up\b/i;

/** The project scripts that belong in the logs window: whatever keeps running while you work. */
export function serverCommands(
  scripts: ReadonlyArray<{
    readonly name: string;
    readonly command: string;
    readonly previewUrl?: string | undefined;
    readonly runOnWorktreeCreate: boolean;
    readonly runOnSettle?: boolean | undefined;
  }>,
): readonly string[] {
  return scripts
    .filter(
      (script) =>
        !script.runOnWorktreeCreate &&
        !script.runOnSettle &&
        (script.previewUrl !== undefined ||
          SERVER_NAME.test(script.name) ||
          SERVER_COMMAND.test(script.command)),
    )
    .slice(0, 6)
    .map((script) => script.command);
}
