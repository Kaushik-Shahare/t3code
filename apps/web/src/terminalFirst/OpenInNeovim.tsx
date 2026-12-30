import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";
import { SquarePenIcon } from "lucide-react";

import { OPEN_FAVORITE_EDITOR_ATTRIBUTE } from "../components/chat/OpenInPickerShortcut";
import { Button } from "../components/ui/button";
import { openInNeovim } from "./openFile";
import { terminalFirstThread } from "./threadBridge";

const EDITOR_NAME = "Neovim";

/** Replaces the editor picker: the editor here is always window 3, or a file opened in it. */
export function OpenInPicker(props: {
  readonly environmentId?: EnvironmentId;
  readonly openInCwd?: string | null;
  readonly openInCwdIsFile?: boolean;
  readonly enableShortcut?: boolean;
  readonly displayMode?: "toolbar" | "panel";
  readonly [other: string]: unknown;
}) {
  const gt = useGT();
  // The details card sits right under the top bar, which already has this button.
  if (props.displayMode === "panel") return null;
  const file = props.openInCwdIsFile ? props.openInCwd : null;
  return (
    <Button
      size="xs"
      variant="ghost"
      className="[-webkit-app-region:no-drag]"
      aria-label={file ? gt`Open file in Neovim` : gt`Open Neovim`}
      {...(props.enableShortcut === false ? {} : { [OPEN_FAVORITE_EDITOR_ATTRIBUTE]: "" })}
      onClick={() => {
        if (file && props.environmentId) openInNeovim(props.environmentId, file);
        else terminalFirstThread.current?.openWindow(3);
      }}
    >
      <SquarePenIcon aria-hidden className="size-3.5 text-success" />
      {EDITOR_NAME}
    </Button>
  );
}
