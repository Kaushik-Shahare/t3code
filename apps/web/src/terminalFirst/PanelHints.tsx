import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { msg, useGT, useMessages } from "gt-react";

import type { RightPanelKind, RightPanelSurface } from "../rightPanelStore";
import { useQuietThreadShell } from "../state/entities";
import { useTerminalFirstStore } from "./store";

type Hint = readonly [keys: string, label: string];

const TERMINAL: readonly Hint[] = [
  ["^a %", msg("split")],
  ["^a z", msg("zoom")],
  ["^a x", msg("close pane")],
  ["^a c", msg("new window")],
  ["^a H J K L", msg("resize")],
  ["⌘;", msg("app keys")],
  ["⌘⌥b", msg("panel")],
];

const HINTS = {
  sidebar: [
    ["⌘1-9", msg("jump")],
    ["⏎", msg("open")],
    ["h l", msg("fold")],
    ["^a H L", msg("resize")],
  ],
  chat: [
    ["^a %", msg("split Claude")],
    ["^l", msg("panel")],
    ["SPC g d", msg("diff")],
    ["SPC p", msg("browser")],
    ["{ }", msg("prompt")],
    ["/", msg("find")],
    ["SPC a m", msg("model")],
    ["SPC i", msg("details")],
    ["^a H L", msg("resize")],
    ["^c", msg("stop")],
    ["SPC ?", msg("hide hints")],
  ],
  terminal: TERMINAL,
} satisfies Record<string, readonly Hint[]>;

const TABS: Hint = ["[ ]", msg("tabs")];
const CLOSE: Hint = ["q", msg("close panel")];

const PANEL_HINTS: Partial<Record<RightPanelKind, readonly Hint[]>> = {
  diff: [
    TABS,
    ["j k", msg("line")],
    ["J K", msg("scroll")],
    ["e", msg("open line in Neovim")],
    ["{ }", msg("change")],
    ["( )", msg("file")],
    ["o", msg("fold")],
    ["^a H L", msg("resize")],
    ["z M", msg("fold all")],
    ["z R", msg("unfold all")],
    CLOSE,
  ],
  subagents: [
    TABS,
    ["j k", msg("subagent")],
    ["⏎", msg("open")],
    ["J K", msg("scroll")],
    ["h l", msg("fold")],
    CLOSE,
  ],
  thread: [
    ["⌘⇧[ ]", msg("tabs")],
    ["^a %", msg("another split")],
    ["^a x", msg("close split")],
    ["^a H J K L", msg("resize")],
    ["^a z", msg("zoom")],
    ["^h", msg("main chat")],
  ],
  preview: [
    ["⌘⇧[ ]", msg("tabs")],
    ["⌘l", msg("address")],
    ["⌘r", msg("reload")],
    ["⌘f", msg("find")],
    ["⌘t", msg("new tab")],
    ["⌘⌥b", msg("close panel")],
  ],
  files: [TABS, ["j k", msg("move")], ["h l", msg("fold")], ["⏎", msg("open")], CLOSE],
  terminal: [["⌘⇧[ ]", msg("tabs")], ...TERMINAL.slice(-2)],
};

const SUBAGENT: readonly Hint[] = [
  TABS,
  ["q", msg("back to subagents")],
  ["j k", msg("scroll")],
  ["{ }", msg("prompt")],
  ["^a z", msg("zoom")],
  ["^h", msg("main chat")],
];

/** The keys worth knowing for one section, always on its bottom edge. */
export function PanelHints(props: {
  readonly of: keyof typeof HINTS | "panel";
  readonly surface?: RightPanelSurface | null;
  readonly environmentId?: EnvironmentId | null;
}) {
  const gt = useGT();
  const m = useMessages();
  const { surface, environmentId } = props;
  const shell = useQuietThreadShell(
    surface?.kind === "thread" && environmentId
      ? scopeThreadRef(environmentId, surface.threadId)
      : null,
  );
  const subagent =
    surface?.kind === "linked-thread" ||
    (surface?.kind === "thread" && shell?.lineage.sideChat !== true);
  const shown = useTerminalFirstStore(({ hints, vim }) => hints && vim);
  if (!shown) return null;
  const hints =
    props.of !== "panel"
      ? HINTS[props.of]
      : surface
        ? subagent
          ? SUBAGENT
          : (PANEL_HINTS[surface.kind] ?? [TABS, CLOSE])
        : ([["q", msg("close panel")]] satisfies readonly Hint[]);
  return (
    <div data-tf-hints role="note" aria-label={gt`Shortcuts`}>
      {hints.map(([keys, label]) => (
        <span key={keys}>
          <kbd>{keys}</kbd> {m(label)}
        </span>
      ))}
    </div>
  );
}
