import type { FileDiffMetadata, SelectedLineRange } from "@pierre/diffs";
import { useEffect, useEffectEvent } from "react";
import { create } from "zustand";

export type DiffMove =
  | { readonly type: "file"; readonly direction: 1 | -1 }
  | { readonly type: "change"; readonly direction: 1 | -1 }
  | { readonly type: "fold"; readonly change: "toggle" | "close" | "open" }
  | { readonly type: "fold-all"; readonly collapsed: boolean }
  | { readonly type: "open" };

export interface DiffFile {
  readonly fileKey: string;
  readonly path: string;
  readonly collapsed: boolean;
  /** First line of each change, on the side that has it. */
  readonly changes: ReadonlyArray<{
    readonly line: number;
    readonly side: "additions" | "deletions";
  }>;
}

export function diffChanges(diff: FileDiffMetadata): DiffFile["changes"] {
  return diff.hunks.flatMap((hunk) =>
    hunk.hunkContent.flatMap((content): DiffFile["changes"] => {
      if (content.type !== "change") return [];
      return content.additions > 0
        ? [
            {
              line: hunk.additionStart + content.additionLineIndex - hunk.additionLineIndex,
              side: "additions",
            },
          ]
        : [
            {
              line: hunk.deletionStart + content.deletionLineIndex - hunk.deletionLineIndex,
              side: "deletions",
            },
          ];
    }),
  );
}

export interface DiffCursor {
  readonly fileKey: string;
  /** Index into the file's changes; -1 is its header. */
  readonly change: number;
}

/** Where a move lands. Changes run on into the next file, and folded files count as one stop. */
export function moveDiffCursor(
  files: readonly DiffFile[],
  cursor: DiffCursor | null,
  move: Extract<DiffMove, { type: "file" | "change" }>,
): DiffCursor | null {
  const index = cursor ? files.findIndex((file) => file.fileKey === cursor.fileKey) : -1;
  if (index === -1 || !cursor) {
    const first = files[0];
    return first ? { fileKey: first.fileKey, change: -1 } : null;
  }
  const header = (at: number): DiffCursor => ({
    fileKey: files[Math.max(0, Math.min(at, files.length - 1))]!.fileKey,
    change: -1,
  });
  if (move.type === "file") {
    // From inside a file, back goes to its own header first, as `{` does in an editor.
    if (move.direction === -1 && cursor.change > -1) return header(index);
    return header(index + move.direction);
  }
  const stops = files.flatMap((file) =>
    file.collapsed || file.changes.length === 0
      ? [{ fileKey: file.fileKey, change: -1 }]
      : file.changes.map((_, change) => ({ fileKey: file.fileKey, change })),
  );
  const at = stops.findIndex(
    (stop) => stop.fileKey === cursor.fileKey && stop.change === cursor.change,
  );
  if (at !== -1) return stops[at + move.direction] ?? cursor;
  // On the header of an unfolded file: its first change is next, and the stop before it is back.
  const first = stops.findIndex((stop) => stop.fileKey === cursor.fileKey);
  return stops[move.direction === 1 ? first : first - 1] ?? cursor;
}

export const useDiffCursor = create<{
  readonly cursor: DiffCursor | null;
  /** The cursor's change, highlighted like a line selection. */
  readonly lines: { readonly id: string; readonly range: SelectedLineRange } | null;
}>()(() => ({ cursor: null, lines: null }));

export const diffNavigator: { current: ((move: DiffMove) => void) | null } = { current: null };

/** The file under the top edge of the diff, for when the user scrolled away from the cursor. */
function fileInView(files: readonly DiffFile[], cursor: DiffCursor | null): DiffCursor | null {
  const headers = [...document.querySelectorAll<HTMLElement>("[data-diff-file-key]")].filter(
    (header) => header.getClientRects().length > 0,
  );
  if (headers.length === 0) return cursor;
  if (headers.some((header) => header.dataset.diffFileKey === cursor?.fileKey)) return cursor;
  const top = headers.toSorted(
    (left, right) => left.getBoundingClientRect().top - right.getBoundingClientRect().top,
  )[0]!;
  const file = files.find((candidate) => candidate.fileKey === top.dataset.diffFileKey);
  return file ? { fileKey: file.fileKey, change: -1 } : cursor;
}

/** Lets normal-mode keys walk and fold the diff on screen. */
export function DiffNavigator(props: {
  readonly files: ReadonlyArray<{
    readonly fileKey: string;
    readonly filePath: string;
    readonly collapsed: boolean;
    readonly fileDiff: FileDiffMetadata;
  }>;
  readonly reveal: (fileKey: string, range: SelectedLineRange | undefined) => void;
  readonly toggleCollapsed: (fileKey: string) => void;
  readonly setAllCollapsed: (collapsed: boolean) => void;
  readonly openFile: (path: string, line: number | null) => void;
}): null {
  const run = useEffectEvent((move: DiffMove) => {
    if (move.type === "fold-all") {
      props.setAllCollapsed(move.collapsed);
      return;
    }
    const files = props.files.map(({ fileKey, filePath, collapsed, fileDiff }): DiffFile => ({
      fileKey,
      path: filePath,
      collapsed,
      changes: diffChanges(fileDiff),
    }));
    const { cursor } = useDiffCursor.getState();
    const current = fileInView(files, cursor);
    if (move.type === "file" || move.type === "change") {
      // The first J marks the file already on top instead of skipping it.
      const next =
        move.type === "file" && current !== cursor ? current : moveDiffCursor(files, current, move);
      if (!next) return;
      const change = files.find((file) => file.fileKey === next.fileKey)?.changes[next.change];
      const range = change && {
        start: change.line,
        end: change.line,
        side: change.side,
        endSide: change.side,
      };
      useDiffCursor.setState({ cursor: next, lines: range ? { id: next.fileKey, range } : null });
      props.reveal(next.fileKey, range);
      return;
    }
    const file = files.find((candidate) => candidate.fileKey === current?.fileKey) ?? files[0];
    if (!file) return;
    if (move.type === "open") {
      const change = file.changes[current?.change ?? -1];
      props.openFile(file.path, change?.side === "additions" ? change.line : null);
      return;
    }
    useDiffCursor.setState({ cursor: { fileKey: file.fileKey, change: -1 }, lines: null });
    if (move.change === "toggle" || file.collapsed !== (move.change === "close")) {
      props.toggleCollapsed(file.fileKey);
      props.reveal(file.fileKey, undefined);
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- lets the window-level keymap reach the diff on screen
  useEffect(() => {
    const navigator = (move: DiffMove) => run(move);
    diffNavigator.current = navigator;
    return () => {
      if (diffNavigator.current === navigator) diffNavigator.current = null;
    };
  }, []);
  return null;
}
