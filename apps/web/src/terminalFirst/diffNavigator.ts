import type { FileDiffMetadata, SelectedLineRange } from "@pierre/diffs";
import { useEffect, useEffectEvent, useRef } from "react";
import { create } from "zustand";

import type { CodeViewRevealAlign } from "../components/diffs/useCodeViewFileReveal";

export type DiffMove =
  | { readonly type: "line" | "change" | "file" | "end"; readonly direction: 1 | -1 }
  | { readonly type: "fold"; readonly change: "toggle" | "close" | "open" }
  | { readonly type: "fold-all"; readonly collapsed: boolean }
  | { readonly type: "open" }
  /** The user scrolled: pick the cursor up again from what is on screen. */
  | { readonly type: "scrolled" };

export interface DiffRow {
  readonly line: number;
  readonly side: "additions" | "deletions";
  /** Where the row is in the file on disk; for a removed line, what took its place. */
  readonly fileLine: number;
  /** The first row of a change. */
  readonly startsChange: boolean;
}

export interface DiffFile {
  readonly fileKey: string;
  readonly path: string;
  readonly collapsed: boolean;
  readonly rows: () => readonly DiffRow[];
}

/** The changed lines and their context, top to bottom as the diff shows them. */
export function diffRows(diff: FileDiffMetadata, split: boolean): readonly DiffRow[] {
  const rows: DiffRow[] = [];
  for (const hunk of diff.hunks) {
    const newLine = (index: number) => hunk.additionStart + index - hunk.additionLineIndex;
    const oldLine = (index: number) => hunk.deletionStart + index - hunk.deletionLineIndex;
    for (const content of hunk.hunkContent) {
      const first = newLine(content.additionLineIndex);
      if (content.type === "context") {
        for (let at = 0; at < content.lines; at += 1) {
          const line = first + at;
          rows.push({ line, side: "additions", fileLine: line, startsChange: false });
        }
        continue;
      }
      const { additions, deletions } = content;
      // Side by side, a removed line shares its row with the line that replaced it.
      const removed = (at: number): DiffRow => ({
        line: oldLine(content.deletionLineIndex) + at,
        side: "deletions",
        fileLine: Math.max(1, first + Math.min(at, Math.max(0, additions - 1))),
        startsChange: at === 0 && additions === 0,
      });
      if (!split) for (let at = 0; at < deletions; at += 1) rows.push(removed(at));
      for (let at = 0; at < additions; at += 1) {
        const line = first + at;
        rows.push({ line, side: "additions", fileLine: line, startsChange: at === 0 });
      }
      if (split) for (let at = additions; at < deletions; at += 1) rows.push(removed(at));
    }
  }
  return rows;
}

export interface DiffCursor {
  readonly fileKey: string;
  /** Null on the file's header. */
  readonly row: DiffRow | null;
}

const sameRow = (left: DiffRow | null, right: DiffRow | null) =>
  left?.line === right?.line && left?.side === right?.side;

/** Where a move lands. Each file is its header and, unless folded, its lines. */
export function moveDiffCursor(
  files: readonly DiffFile[],
  cursor: DiffCursor | null,
  { type, direction }: Extract<DiffMove, { direction: 1 | -1 }>,
): DiffCursor | null {
  const rowsOf = (file: DiffFile) => (file.collapsed ? [] : file.rows());
  const header = (file: DiffFile): DiffCursor => ({ fileKey: file.fileKey, row: null });
  const index = cursor ? files.findIndex((file) => file.fileKey === cursor.fileKey) : -1;
  const file = files[index];
  if (type === "end" || !cursor || !file) {
    const target = files.at(type === "end" && direction === 1 ? -1 : 0);
    if (!target) return null;
    const row = type === "end" && direction === 1 ? rowsOf(target).at(-1) : undefined;
    return row ? { fileKey: target.fileKey, row } : header(target);
  }
  const next = files[index + direction];
  if (type === "file") {
    // From inside a file, back goes to its own header first, as `{` does in an editor.
    if (direction === -1 && cursor.row) return header(file);
    return next ? header(next) : cursor;
  }

  const rows = rowsOf(file);
  const at = cursor.row ? rows.findIndex((row) => sameRow(row, cursor.row)) : -1;
  const isStop = (row: DiffRow) => type === "line" || row.startsChange;
  const beside =
    direction === 1
      ? rows.find((row, position) => position > at && isStop(row))
      : rows.findLast((row, position) => position < at && isStop(row));
  if (beside) return { fileKey: file.fileKey, row: beside };
  if (type === "line" && direction === -1 && cursor.row) return header(file);
  if (!next) return cursor;
  if (type === "line" && direction === 1) return header(next);
  // Into the file above from below, or on to the next file's change; a folded file is one stop.
  const row = direction === 1 ? rowsOf(next).find(isStop) : rowsOf(next).findLast(isStop);
  return row ? { fileKey: next.fileKey, row } : header(next);
}

export const useDiffCursor = create<{
  readonly cursor: DiffCursor | null;
  /** The cursor's line, highlighted like a selection. */
  readonly lines: { readonly id: string; readonly range: SelectedLineRange } | null;
}>()(() => ({ cursor: null, lines: null }));

export const diffNavigator: { current: ((move: DiffMove) => void) | null } = { current: null };

const scrollerOf = (element: Element): Element | null => {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent;
  }
  return null;
};

/**
 * What the diff shows, top to bottom. Rows are drawn in each file's shadow root, only near the
 * viewport, with their line number on the gutter cell.
 */
function visibleStops(files: readonly DiffFile[]): readonly DiffCursor[] {
  const stops: DiffCursor[] = [];
  const headers = [...document.querySelectorAll<HTMLElement>("[data-diff-file-key]")]
    .filter((header) => header.getClientRects().length > 0)
    .map((header) => ({ header, host: header.closest("diffs-container") ?? header }))
    .toSorted((a, b) => a.host.getBoundingClientRect().top - b.host.getBoundingClientRect().top);
  const scroller = headers[0] && scrollerOf(headers[0].host);
  if (!scroller) return stops;
  const { top, bottom } = scroller.getBoundingClientRect();
  for (const { header, host } of headers) {
    const file = files.find((candidate) => candidate.fileKey === header.dataset.diffFileKey);
    const hostTop = host.getBoundingClientRect().top;
    if (!file || hostTop >= bottom) continue;
    if (hostTop >= top - 1) stops.push({ fileKey: file.fileKey, row: null });
    if (file.collapsed) continue;
    const linesTop = Math.max(top, header.getBoundingClientRect().bottom);
    const shown = new Set<string>();
    for (const cell of host.shadowRoot?.querySelectorAll<HTMLElement>("[data-column-number]") ??
      []) {
      const rect = cell.getBoundingClientRect();
      if (rect.top < linesTop - 1 || rect.bottom > bottom + 1) continue;
      const removed = cell.dataset.lineType === "change-deletion";
      if (!removed && cell.closest("[data-deletions]")) continue;
      shown.add(`${removed ? "deletions" : "additions"}${cell.dataset.columnNumber}`);
    }
    for (const row of file.rows()) {
      if (shown.has(`${row.side}${row.line}`)) stops.push({ fileKey: file.fileKey, row });
    }
  }
  return stops;
}

/** Lets normal-mode keys walk and fold the diff on screen. */
export function DiffNavigator(props: {
  readonly files: ReadonlyArray<{
    readonly fileKey: string;
    readonly filePath: string;
    readonly collapsed: boolean;
    readonly fileDiff: FileDiffMetadata;
  }>;
  readonly split: boolean;
  readonly reveal: (
    fileKey: string,
    range: SelectedLineRange | undefined,
    align: CodeViewRevealAlign,
  ) => void;
  readonly cancelReveal: () => void;
  readonly toggleCollapsed: (fileKey: string) => void;
  readonly setAllCollapsed: (collapsed: boolean) => void;
  readonly openFile: (path: string, line: number | null) => void;
}): null {
  const scrolledAway = useRef(false);
  const run = useEffectEvent((move: DiffMove) => {
    if (move.type === "scrolled") {
      scrolledAway.current = true;
      props.cancelReveal();
      return;
    }
    if (move.type === "fold-all") {
      props.setAllCollapsed(move.collapsed);
      return;
    }
    const files = props.files.map(({ fileKey, filePath, collapsed, fileDiff }): DiffFile => ({
      fileKey,
      path: filePath,
      collapsed,
      rows: () => diffRows(fileDiff, props.split),
    }));
    let { cursor } = useDiffCursor.getState();
    const lost = !files.some((file) => file.fileKey === cursor?.fileKey);
    const stops = scrolledAway.current || lost ? visibleStops(files) : [];
    scrolledAway.current = false;
    const onScreen =
      stops.length === 0 ||
      stops.some((stop) => stop.fileKey === cursor?.fileKey && sameRow(stop.row, cursor.row));
    const backwards = "direction" in move && move.direction === -1;
    if (!onScreen) cursor = stops.at(backwards ? -1 : 0) ?? cursor;

    if ("direction" in move) {
      // Off screen, the first step only brings the cursor back into view, as in an editor.
      const next = onScreen || move.type !== "line" ? moveDiffCursor(files, cursor, move) : cursor;
      if (!next) return;
      const range = next.row && {
        start: next.row.line,
        end: next.row.line,
        side: next.row.side,
        endSide: next.row.side,
      };
      useDiffCursor.setState({ cursor: next, lines: range ? { id: next.fileKey, range } : null });
      if (range) props.reveal(next.fileKey, range, move.type === "line" ? "nearest" : "center");
      else if (
        move.type !== "line" ||
        !visibleStops(files).some((stop) => stop.fileKey === next.fileKey && !stop.row)
      )
        props.reveal(next.fileKey, undefined, "start");
      return;
    }
    const file = files.find((candidate) => candidate.fileKey === cursor?.fileKey) ?? files[0];
    if (!file) return;
    if (move.type === "open") {
      // On a header, the file's first change.
      const row = cursor?.row ?? file.rows().find((candidate) => candidate.startsChange);
      props.openFile(file.path, row?.fileLine ?? null);
      return;
    }
    if (move.change === "toggle" || file.collapsed !== (move.change === "close")) {
      useDiffCursor.setState({ cursor: { fileKey: file.fileKey, row: null }, lines: null });
      props.toggleCollapsed(file.fileKey);
      props.reveal(file.fileKey, undefined, "start");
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
