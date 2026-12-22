/**
 * Adapter over pi-tui Editor internals. This is the ONLY file that touches
 * private Editor members (state, undoStack, pushUndoSnapshot, undo, ...).
 * If a pi upgrade breaks vim mode, look here first.
 */

import type { Pos } from "./motions.ts";

type Snapshot = { state: { lines: string[]; cursorLine: number; cursorCol: number }; pastes: unknown; pasteCounter: number };

// biome-ignore lint/suspicious/noExplicitAny: deliberately reaching into Editor internals
type AnyEditor = any;

/** Selection to highlight: charwise with inclusive end, or linewise by line index (inclusive). */
export type Highlight =
	| { kind: "char"; start: Pos; end: Pos; on: string; off: string }
	| { kind: "line"; start: number; end: number; on: string; off: string };

export class EditorBuffer {
	private redoStack: Snapshot[] = [];

	constructor(private readonly ed: AnyEditor) {}

	/**
	 * Wrap the editor's private layoutText() to inject highlight escape codes around the
	 * selection. buildVisualLineMap() uses the same wrapping, giving the logical line and
	 * start column of every layout row.
	 */
	installHighlighter(get: () => Highlight | null): void {
		const ed = this.ed;
		if (typeof ed.layoutText !== "function" || typeof ed.buildVisualLineMap !== "function") return;
		const orig = ed.layoutText.bind(ed);
		ed.layoutText = (width: number) => {
			const out = orig(width);
			const sel = get();
			if (!sel) return out;
			const lines: string[] = ed.state.lines;
			if (lines.length === 1 && lines[0] === "") return out;
			const vls = ed.buildVisualLineMap(width);
			if (!Array.isArray(vls) || vls.length !== out.length) return out;
			for (let i = 0; i < out.length; i++) {
				const row = out[i];
				const vl = vls[i];
				const ln: number = vl.logicalLine;
				const L = lines[ln] ?? "";
				let s: number;
				let e: number;
				if (sel.kind === "line") {
					if (ln < sel.start || ln > sel.end) continue;
					s = 0;
					e = L.length;
				} else {
					if (ln < sel.start.line || ln > sel.end.line) continue;
					s = ln === sel.start.line ? sel.start.col : 0;
					e = ln === sel.end.line ? sel.end.col + 1 : L.length;
				}
				const text: string = row.text;
				if (text.length === 0) {
					// Show selected empty lines as one highlighted cell.
					if (L.length === 0) {
						row.text = `${sel.on} ${sel.off}`;
						if (row.hasCursor) row.cursorPos = sel.on.length;
					}
					continue;
				}
				const ls = Math.max(0, Math.min(text.length, s - vl.startCol));
				const le = Math.max(0, Math.min(text.length, e - vl.startCol));
				if (le <= ls) continue;
				row.text = text.slice(0, ls) + sel.on + text.slice(ls, le) + sel.off + text.slice(le);
				if (row.hasCursor && typeof row.cursorPos === "number") {
					const cp: number = row.cursorPos;
					row.cursorPos = cp + (cp >= ls ? sel.on.length : 0) + (cp >= le ? sel.off.length : 0);
				}
			}
			return out;
		};
	}

	get text(): string {
		return this.ed.getText();
	}

	get lines(): string[] {
		return this.ed.state.lines;
	}

	get cursor(): Pos {
		return { line: this.ed.state.cursorLine, col: this.ed.state.cursorCol };
	}

	get undoDepth(): number {
		return this.ed.undoStack?.length ?? 0;
	}

	get isBrowsingHistory(): boolean {
		return (this.ed.historyIndex ?? -1) > -1;
	}

	setCursor(p: Pos): void {
		const lines = this.lines;
		const line = Math.max(0, Math.min(p.line, lines.length - 1));
		const col = Math.max(0, Math.min(p.col, (lines[line] ?? "").length));
		this.ed.state.cursorLine = line;
		if (typeof this.ed.setCursorCol === "function") this.ed.setCursorCol(col);
		else this.ed.state.cursorCol = col;
		this.ed.lastAction = null;
		this.requestRender();
	}

	/** Replace the whole buffer (as one undoable change) and place the cursor. */
	edit(lines: string[], cursor: Pos): void {
		this.ed.cancelAutocomplete?.();
		this.ed.exitHistoryBrowsing?.();
		this.ed.pushUndoSnapshot();
		this.redoStack = [];
		this.ed.state.lines = lines.length ? lines : [""];
		this.setCursor(cursor);
		this.notifyChange();
	}

	/** Push an undo snapshot of the current state (used when entering insert mode via i/a). */
	pushUndo(): void {
		this.ed.exitHistoryBrowsing?.();
		this.ed.pushUndoSnapshot();
	}

	/** Drop undo snapshots above `depth` (to collapse an insert session into one undo step). */
	truncateUndo(depth: number): void {
		const stack = this.ed.undoStack?.stack;
		if (Array.isArray(stack) && stack.length > depth) stack.length = depth;
	}

	clearRedo(): void {
		this.redoStack = [];
	}

	undo(): boolean {
		if (!this.undoDepth) return false;
		const current = this.capture();
		this.ed.cancelAutocomplete?.();
		this.ed.undo();
		this.redoStack.push(current);
		this.requestRender();
		return true;
	}

	redo(): boolean {
		const snap = this.redoStack.pop();
		if (!snap) return false;
		this.ed.cancelAutocomplete?.();
		this.ed.pushUndoSnapshot();
		Object.assign(this.ed.state, snap.state);
		this.ed.pastes = snap.pastes;
		this.ed.pasteCounter = snap.pasteCounter;
		this.ed.lastAction = null;
		this.ed.preferredVisualCol = null;
		this.notifyChange();
		this.requestRender();
		return true;
	}

	private capture(): Snapshot {
		return structuredClone({ state: this.ed.state, pastes: this.ed.pastes, pasteCounter: this.ed.pasteCounter });
	}

	private notifyChange(): void {
		this.ed.onChange?.(this.ed.getText());
	}

	private requestRender(): void {
		this.ed.tui?.requestRender?.();
	}
}
