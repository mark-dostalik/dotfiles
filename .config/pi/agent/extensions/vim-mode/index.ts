/**
 * Vim mode for the pi input editor.
 *
 * Normal mode supports counts, operators (d c y gu gU g~), motions
 * (h j k l w W b B e E ge gE 0 ^ $ _ + - gg G f F t T ; , %), text objects
 * (iw aw iW aW ip ap i" a" i' a' i` a` i( a( ib i[ a[ i{ a{ iB i< a<),
 * and commands (i a I A o O x X s S r ~ J D C Y p P u ctrl-r . v V gv).
 *
 * Visual (v) and visual-line (V) modes support all motions and text objects,
 * plus d x X D y Y c s C S R r J ~ u U gu gU g~ p P o O, v/V to switch or exit.
 *
 * y/d/c/x/p use the macOS clipboard. j/k move by logical line; at the
 * first/last line of an empty prompt they browse prompt history.
 * Escape in normal mode (with nothing pending) is passed through to pi
 * (e.g. to abort the agent).
 *
 * The terminal's real cursor is used (showHardwareCursor) so its shape can
 * follow the mode: bar in insert, block in normal/visual.
 */

import { CustomEditor, type ExtensionAPI, type KeybindingsManager, type Theme } from "@earendil-works/pi-coding-agent";
import {
	type EditorTheme,
	decodePrintableKey,
	matchesKey,
	type TUI,
	truncateToWidth,
	visibleWidth,
} from "@earendil-works/pi-tui";
import { EditorBuffer } from "./buffer.ts";
import {
	bracketObject,
	charClass,
	Doc,
	type FindKind,
	findInLine,
	firstNonBlank,
	matchPair,
	type Pos,
	paragraphObject,
	quoteObject,
	type Range,
	wordBackward,
	wordEnd,
	wordEndBackward,
	wordForward,
	wordObject,
} from "./motions.ts";
import { Register } from "./register.ts";

// ---------------------------------------------------------------------------
// Command grammar

type Op = "d" | "c" | "y" | "gu" | "gU" | "g~";

type Motion =
	| { k: "simple"; key: string }
	| { k: "find"; kind: FindKind; ch: string }
	| { k: "repeatFind"; reverse: boolean };

type TextObj = { around: boolean; ch: string };

type Cmd =
	| { t: "move"; count?: number; motion: Motion }
	| { t: "op"; op: Op; count?: number; motion?: Motion; obj?: TextObj; linewise?: boolean }
	| { t: "simple"; key: string; count?: number; arg?: string }
	| { t: "vcmd"; key: string; count?: number; arg?: string }
	| { t: "vobj"; obj: TextObj; count?: number };

type ParseResult = Cmd | "incomplete" | "invalid";

const ALIASES: Record<string, string> = { x: "dl", X: "dh", s: "cl", S: "cc", D: "d$", C: "c$", Y: "y$" };
const SIMPLE_MOTIONS = "hjklwWbBeE0^$G_+-%";
const SIMPLE_CMDS = "iaIAoOpPJ~u.vV";
const OBJECT_CHARS = "wWp\"'`()b[]{}B<>";

function parseMotion(s: string, j: number): { motion: Motion; next: number } | "incomplete" | "invalid" {
	const ch = s[j];
	if (ch === undefined) return "incomplete";
	if (SIMPLE_MOTIONS.includes(ch)) return { motion: { k: "simple", key: ch }, next: j + 1 };
	if (ch === "g") {
		const n = s[j + 1];
		if (n === undefined) return "incomplete";
		if (n === "g" || n === "e" || n === "E") return { motion: { k: "simple", key: `g${n}` }, next: j + 2 };
		return "invalid";
	}
	if (ch === "f" || ch === "F" || ch === "t" || ch === "T") {
		const c = s[j + 1];
		if (c === undefined) return "incomplete";
		return { motion: { k: "find", kind: ch, ch: c }, next: j + 2 };
	}
	if (ch === ";" || ch === ",") return { motion: { k: "repeatFind", reverse: ch === "," }, next: j + 1 };
	return "invalid";
}

export function parse(keys: string): ParseResult {
	let i = 0;
	let s = keys;
	const readCount = (): number | undefined => {
		let digits = "";
		while (i < s.length && /[0-9]/.test(s[i]!) && !(digits === "" && s[i] === "0")) digits += s[i++];
		return digits ? Number.parseInt(digits, 10) : undefined;
	};
	const c1 = readCount();
	if (i >= s.length) return "incomplete";

	const alias = ALIASES[s[i]!];
	if (alias) {
		s = s.slice(0, i) + alias + s.slice(i + 1);
	}

	let op: Op | undefined;
	if (s[i] === "d" || s[i] === "c" || s[i] === "y") {
		op = s[i] as Op;
		i += 1;
	} else if (s[i] === "g" && (s[i + 1] === "u" || s[i + 1] === "U" || s[i + 1] === "~")) {
		op = s.slice(i, i + 2) as Op;
		i += 2;
	}

	if (op) {
		const c2 = readCount();
		const count = c1 !== undefined || c2 !== undefined ? (c1 ?? 1) * (c2 ?? 1) : undefined;
		if (i >= s.length) return "incomplete";
		const last = op[op.length - 1]!;
		if (s[i] === last) return { t: "op", op, count, linewise: true }; // dd cc yy guu gUU g~~
		if (op.length === 2 && s.slice(i) === "g") return "incomplete";
		if (op.length === 2 && s.slice(i, i + 2) === op) return { t: "op", op, count, linewise: true }; // gugu
		if (s[i] === "i" || s[i] === "a") {
			const ch = s[i + 1];
			if (ch === undefined) return "incomplete";
			if (!OBJECT_CHARS.includes(ch)) return "invalid";
			return { t: "op", op, count, obj: { around: s[i] === "a", ch } };
		}
		const m = parseMotion(s, i);
		if (typeof m === "string") return m;
		return { t: "op", op, count, motion: m.motion };
	}

	const ch = s[i]!;
	if (SIMPLE_CMDS.includes(ch)) return { t: "simple", key: ch, count: c1 };
	if (ch === "g" && s[i + 1] === "v") return { t: "simple", key: "gv", count: c1 };
	if (ch === "r") {
		const arg = s[i + 1];
		if (arg === undefined) return "incomplete";
		return { t: "simple", key: "r", count: c1, arg };
	}
	const m = parseMotion(s, i);
	if (typeof m === "string") return m;
	return { t: "move", count: c1, motion: m.motion };
}

const VISUAL_CMDS = "dxXDyYcsCSRJ~uUpPoOvV";

/** Parser for keys typed in visual mode: operators act immediately on the selection. */
export function parseVisual(keys: string): ParseResult {
	let i = 0;
	let digits = "";
	while (i < keys.length && /[0-9]/.test(keys[i]!) && !(digits === "" && keys[i] === "0")) digits += keys[i++];
	const count = digits ? Number.parseInt(digits, 10) : undefined;
	const ch = keys[i];
	if (ch === undefined) return "incomplete";
	if (ch === "r") {
		const arg = keys[i + 1];
		return arg === undefined ? "incomplete" : { t: "vcmd", key: "r", count, arg };
	}
	if (VISUAL_CMDS.includes(ch)) return { t: "vcmd", key: ch, count };
	if (ch === "g") {
		const n = keys[i + 1];
		if (n === undefined) return "incomplete";
		if (n === "u" || n === "U" || n === "~") return { t: "vcmd", key: `g${n}`, count };
	}
	if (ch === "i" || ch === "a") {
		const o = keys[i + 1];
		if (o === undefined) return "incomplete";
		if (!OBJECT_CHARS.includes(o)) return "invalid";
		return { t: "vobj", obj: { around: ch === "a", ch: o }, count };
	}
	const m = parseMotion(keys, i);
	if (typeof m === "string") return m;
	return { t: "move", count, motion: m.motion };
}

// ---------------------------------------------------------------------------
// Editor

type Mode = "normal" | "insert" | "visual";
type Visual = { anchor: Pos; linewise: boolean };

/** Escape codes used to highlight the visual selection, derived from the pi theme. */
function selectionStyle(theme: Theme | undefined): { on: string; off: string } {
	try {
		const s = theme?.bg("selectedBg", "\u0000");
		const [on, off] = s?.split("\u0000") ?? [];
		if (on && off) return { on, off };
	} catch {
		// fall through
	}
	return { on: "\x1b[48;5;240m", off: "\x1b[49m" };
}

type MotionResult = { pos: Pos; type: "excl" | "incl" | "line" };

type InsertSession = { mark: number; startText: string; pure: boolean; repeat: number };

const BRACKETS: Record<string, [string, string]> = {
	"(": ["(", ")"],
	")": ["(", ")"],
	b: ["(", ")"],
	"[": ["[", "]"],
	"]": ["[", "]"],
	"{": ["{", "}"],
	"}": ["{", "}"],
	B: ["{", "}"],
	"<": ["<", ">"],
	">": ["<", ">"],
};

function isRecordableInsertKey(data: string): boolean {
	if (data === "\x7f" || data === "\b") return true; // backspace
	if (data.startsWith("\x1b[200~")) return true; // bracketed paste
	if (decodePrintableKey(data) !== undefined) return true;
	for (const ch of data) if (ch.charCodeAt(0) < 32 && ch !== "\t") return false;
	return data.length > 0;
}

/** Split terminal input into individual printable keys, or return undefined if it is a control/escape sequence. */
function printableKeys(data: string): string[] | undefined {
	if (!data.includes("\x1b") && [...data].every((c) => c.charCodeAt(0) >= 32 && c !== "\x7f")) return [...data];
	const decoded = decodePrintableKey(data);
	return decoded !== undefined ? [decoded] : undefined;
}

export class VimEditor extends CustomEditor {
	private mode: Mode = "insert";
	private vis: Visual | null = null;
	private lastVisual: (Visual & { cursor: Pos }) | null = null;
	private pending = "";
	private wantCol = 0;
	/** Cursor position when wantCol was last set; if the cursor moved some other way, wantCol is stale. */
	private wantColAt: Pos | null = null;
	private lastFind: { kind: FindKind; ch: string } | null = null;
	private dot: { cmd: Cmd; insertKeys: string[] } | null = null;
	private recording: string[] | null = null;
	private replaying = false;
	private session: InsertSession | null = null;
	private readonly reg = new Register();
	private readonly buf = new EditorBuffer(this);

	constructor(tui: TUI, theme: EditorTheme, kb: KeybindingsManager, private readonly getTheme?: () => Theme) {
		super(tui, theme, kb);
		// Use the real terminal cursor (instead of pi's drawn block) so its shape can follow the mode.
		tui.setShowHardwareCursor?.(true);
		this.buf.installHighlighter(() => {
			if (this.mode !== "visual" || !this.vis) return null;
			const style = selectionStyle(this.getTheme?.());
			const r = this.visualRange();
			if (r.kind === "line") return { ...style, ...r };
			const doc = this.doc();
			return { ...style, kind: "char", start: doc.toPos(r.start), end: doc.toPos(Math.max(r.start, r.end - 1)) };
		});
	}

	// ---- input --------------------------------------------------------------

	handleInput(data: string): void {
		if (this.mode === "insert") {
			if (matchesKey(data, "escape")) {
				// Close an open autocomplete menu (without aborting the agent), then leave insert mode.
				if (this.isShowingAutocomplete()) super.handleInput(data);
				this.exitInsert();
				return;
			}
			if (this.recording && isRecordableInsertKey(data)) this.recording.push(data);
			super.handleInput(data);
			return;
		}

		// Normal / visual mode
		if (matchesKey(data, "escape")) {
			if (this.pending) this.pending = "";
			else if (this.mode === "visual") this.exitVisual();
			else super.handleInput(data); // abort agent, etc.
			this.tui.requestRender();
			return;
		}
		if (matchesKey(data, "ctrl+r")) {
			this.pending = "";
			if (this.mode === "visual") return;
			this.undoRedo(1, true);
			this.clampNormal();
			return;
		}

		const keys = printableKeys(data);
		if (!keys) {
			// Control keys (enter, arrows, ctrl+c, ...) behave as usual.
			this.pending = "";
			const before = this.getText();
			super.handleInput(data);
			if (this.mode === "visual" && this.getText() !== before) this.exitVisual(); // e.g. submitted
			if (!this.isInsert()) this.clampNormal();
			return;
		}
		for (const k of keys) {
			// A key earlier in this chunk (e.g. "i") may have switched to insert mode.
			if (this.isInsert()) {
				if (this.recording) this.recording.push(k);
				super.handleInput(k);
				continue;
			}
			this.feed(k);
		}
		this.tui.requestRender();
	}

	private isInsert(): boolean {
		return this.mode === "insert";
	}

	private feed(key: string): void {
		this.pending += key;
		const r = this.mode === "visual" ? parseVisual(this.pending) : parse(this.pending);
		if (r === "incomplete") return;
		this.pending = "";
		if (r === "invalid") return;
		this.run(r);
	}

	// ---- execution ----------------------------------------------------------

	private run(cmd: Cmd): void {
		const isChange =
			(cmd.t === "op" && cmd.op !== "y") ||
			(cmd.t === "simple" && !["u", ".", "v", "V", "gv"].includes(cmd.key));
		if (isChange && !this.replaying) {
			this.dot = { cmd, insertKeys: [] };
		}
		switch (cmd.t) {
			case "move":
				this.doMove(cmd.motion, cmd.count);
				break;
			case "op":
				this.doOp(cmd);
				break;
			case "simple":
				this.doSimple(cmd.key, cmd.count, cmd.arg);
				break;
			case "vcmd":
				this.doVisual(cmd.key, cmd.arg);
				break;
			case "vobj":
				this.visualObject(cmd.obj, cmd.count);
				break;
		}
		if (this.mode === "insert") {
			if (isChange && !this.replaying) this.recording = [];
		} else {
			this.clampNormal();
		}
	}

	private doc(): Doc {
		return new Doc(this.buf.lines);
	}

	private evalMotion(m: Motion, count: number | undefined, op?: Op): MotionResult | null {
		const lines = this.buf.lines;
		const cur = this.buf.cursor;
		const doc = new Doc(lines);
		const n = count ?? 1;
		const L = lines[cur.line] ?? "";
		const last = lines.length - 1;
		const at = (o: number): Pos => doc.toPos(o);
		const repeat = (f: (o: number) => number): number => {
			let o = doc.toOffset(cur);
			for (let k = 0; k < n; k++) o = f(o);
			return o;
		};

		if (m.k === "find" || m.k === "repeatFind") {
			let kind: FindKind;
			let ch: string;
			if (m.k === "find") {
				kind = m.kind;
				ch = m.ch;
				this.lastFind = { kind, ch };
			} else {
				if (!this.lastFind) return null;
				ch = this.lastFind.ch;
				kind = this.lastFind.kind;
				if (m.reverse) kind = ({ f: "F", F: "f", t: "T", T: "t" } as const)[kind];
			}
			const col = findInLine(L, cur.col, kind, ch, n, m.k === "repeatFind");
			if (col < 0) return null;
			return { pos: { line: cur.line, col }, type: kind === "f" || kind === "t" ? "incl" : "excl" };
		}

		switch (m.key) {
			case "h":
				return { pos: { line: cur.line, col: Math.max(0, cur.col - n) }, type: "excl" };
			case "l": {
				const limit = op ? L.length : Math.max(0, L.length - 1);
				return { pos: { line: cur.line, col: Math.min(cur.col + n, limit) }, type: "excl" };
			}
			case "j":
			case "k": {
				if (!this.wantColAt || this.wantColAt.line !== cur.line || this.wantColAt.col !== cur.col) {
					this.wantCol = cur.col;
				}
				const line = m.key === "j" ? cur.line + n : cur.line - n;
				if (line < 0 || line > last) {
					if (op) return null;
					if (cur.line === (m.key === "j" ? last : 0)) return null;
				}
				const target = Math.max(0, Math.min(last, line));
				const len = (lines[target] ?? "").length;
				return { pos: { line: target, col: Math.min(this.wantCol, Math.max(0, len - 1)) }, type: "line" };
			}
			case "0":
				return { pos: { line: cur.line, col: 0 }, type: "excl" };
			case "^":
				return { pos: { line: cur.line, col: firstNonBlank(L) }, type: "excl" };
			case "$": {
				const line = Math.min(last, cur.line + n - 1);
				const len = (lines[line] ?? "").length;
				return { pos: { line, col: Math.max(0, len - 1) }, type: "incl" };
			}
			case "_":
			case "+":
			case "-":
			case "G":
			case "gg": {
				let line: number;
				if (m.key === "_") line = cur.line + n - 1;
				else if (m.key === "+") line = cur.line + n;
				else if (m.key === "-") line = cur.line - n;
				else if (m.key === "G") line = count !== undefined ? count - 1 : last;
				else line = count !== undefined ? count - 1 : 0;
				if ((m.key === "+" || m.key === "-") && (line < 0 || line > last)) return null;
				line = Math.max(0, Math.min(last, line));
				return { pos: { line, col: firstNonBlank(lines[line] ?? "") }, type: "line" };
			}
			case "w":
			case "W": {
				const big = m.key === "W";
				const start = doc.toOffset(cur);
				// cw / cW on a non-blank behaves like ce / cE (but stays put at the end of a word)
				if (op === "c" && charClass(doc.text[start], big) !== 0) {
					let o = start;
					for (let k = 0; k < n; k++) {
						const atWordEnd = charClass(doc.text[o + 1], big) !== charClass(doc.text[o], big);
						if (!(k === 0 && atWordEnd)) o = wordEnd(doc, o, big);
					}
					return { pos: at(o), type: "incl" };
				}
				let o = start;
				for (let k = 0; k < n; k++) {
					const prev = o;
					o = wordForward(doc, o, big);
					// dw on the last word of a line does not eat the line break
					if (op && k === n - 1) {
						const pl = at(prev).line;
						if (at(o).line > pl) o = doc.lineStart(pl) + (lines[pl] ?? "").length;
					}
				}
				return { pos: at(o), type: "excl" };
			}
			case "b":
			case "B":
				return { pos: at(repeat((o) => wordBackward(doc, o, m.key === "B"))), type: "excl" };
			case "e":
			case "E":
				return { pos: at(repeat((o) => wordEnd(doc, o, m.key === "E"))), type: "incl" };
			case "ge":
			case "gE":
				return { pos: at(repeat((o) => wordEndBackward(doc, o, m.key === "gE"))), type: "incl" };
			case "%": {
				const o = matchPair(doc, doc.toOffset(cur));
				return o < 0 ? null : { pos: at(o), type: "incl" };
			}
		}
		return null;
	}

	private doMove(m: Motion, count: number | undefined): void {
		const r = this.evalMotion(m, count);
		if (!r) {
			// j/k past the edge of an empty prompt (or while browsing) -> prompt history
			if (this.mode === "normal" && m.k === "simple" && (m.key === "j" || m.key === "k")) {
				const empty = this.buf.lines.length === 1 && this.buf.lines[0] === "";
				if (empty || this.buf.isBrowsingHistory) {
					super.handleInput(m.key === "k" ? "\x1b[A" : "\x1b[B");
					const c = this.buf.cursor;
					this.wantCol = c.col;
				}
			}
			return;
		}
		this.buf.setCursor(r.pos);
		const isVertical = m.k === "simple" && (m.key === "j" || m.key === "k");
		if (!isVertical) this.wantCol = m.k === "simple" && m.key === "$" ? Number.POSITIVE_INFINITY : r.pos.col;
		this.clampNormal();
		this.wantColAt = this.buf.cursor;
	}

	private textObject(obj: TextObj, count: number | undefined): Range | null {
		const doc = this.doc();
		const cur = this.buf.cursor;
		const o = doc.toOffset(cur);
		const { around, ch } = obj;
		if (ch === "w" || ch === "W") return wordObject(doc, o, ch === "W", around);
		if (ch === "p") return paragraphObject(doc, cur.line, around);
		if (ch === '"' || ch === "'" || ch === "`") return quoteObject(doc, o, ch, around);
		const br = BRACKETS[ch];
		if (br) return bracketObject(doc, o, br[0], br[1], around, count ?? 1);
		return null;
	}

	private doOp(cmd: Extract<Cmd, { t: "op" }>): void {
		const cur = this.buf.cursor;
		const lines = this.buf.lines;
		const doc = this.doc();
		const n = cmd.count ?? 1;
		let range: Range | null = null;

		if (cmd.linewise) {
			range = { kind: "line", start: cur.line, end: Math.min(lines.length - 1, cur.line + n - 1) };
		} else if (cmd.obj) {
			range = this.textObject(cmd.obj, cmd.count);
		} else if (cmd.motion) {
			const r = this.evalMotion(cmd.motion, cmd.count, cmd.op);
			if (!r) return;
			if (r.type === "line") {
				range = { kind: "line", start: Math.min(cur.line, r.pos.line), end: Math.max(cur.line, r.pos.line) };
			} else {
				const a = doc.toOffset(cur);
				const b = doc.toOffset(r.pos);
				let s = Math.min(a, b);
				let e = Math.max(a, b);
				const ePos = doc.toPos(e);
				if (r.type === "incl") {
					e = Math.min(e + 1, doc.lineStart(ePos.line) + (lines[ePos.line] ?? "").length);
				} else if (ePos.col === 0 && ePos.line > doc.toPos(s).line) {
					// exclusive motion ending in column 0: stop at end of previous line
					e = doc.lineStart(ePos.line) - 1;
				}
				if (s > e) s = e;
				range = { kind: "char", start: s, end: e };
			}
		}
		if (!range) return;
		this.applyOp(cmd.op, range);
	}

	private applyOp(op: Op, range: Range): void {
		const cur = this.buf.cursor;
		const lines = [...this.buf.lines];
		const doc = new Doc(lines);
		const caseFn =
			op === "gu"
				? (s: string) => s.toLowerCase()
				: op === "gU"
					? (s: string) => s.toUpperCase()
					: op === "g~"
						? swapCase
						: null;

		if (range.kind === "line") {
			const { start: a, end: b } = range;
			const text = `${lines.slice(a, b + 1).join("\n")}\n`;
			if (caseFn) {
				const next = lines.map((l, i) => (i >= a && i <= b ? caseFn(l) : l));
				this.buf.edit(next, { line: a, col: cur.line === a ? cur.col : 0 });
				return;
			}
			if (op === "y") {
				this.reg.set(text, true);
				this.buf.setCursor({ line: a, col: cur.col });
				return;
			}
			this.reg.set(text, true);
			if (op === "d") {
				const next = [...lines.slice(0, a), ...lines.slice(b + 1)];
				const nl = next.length ? next : [""];
				const line = Math.min(a, nl.length - 1);
				this.buf.edit(nl, { line, col: firstNonBlank(nl[line] ?? "") });
				return;
			}
			// c: keep indentation of the first line (autoindent)
			const indent = /^\s*/.exec(lines[a] ?? "")?.[0] ?? "";
			this.buf.edit([...lines.slice(0, a), indent, ...lines.slice(b + 1)], { line: a, col: indent.length });
			this.enterInsert(true);
			return;
		}

		const { start: s, end: e } = range;
		const t = doc.text;
		const text = t.slice(s, e);
		if (caseFn) {
			if (e > s) this.setText2(t.slice(0, s) + caseFn(text) + t.slice(e), s);
			else this.buf.setCursor(doc.toPos(s));
			return;
		}
		if (op === "y") {
			if (text) this.reg.set(text, false);
			this.buf.setCursor(doc.toPos(s));
			return;
		}
		if (e > s) {
			this.reg.set(text, false);
			this.setText2(t.slice(0, s) + t.slice(e), s);
		} else {
			this.buf.setCursor(doc.toPos(s));
		}
		if (op === "c") this.enterInsert(e > s);
	}

	/** Replace whole text and put the cursor at offset `cursorOffset` of the new text. */
	private setText2(text: string, cursorOffset: number): void {
		const lines = text.split("\n");
		this.buf.edit(lines, new Doc(lines).toPos(cursorOffset));
	}

	private doSimple(key: string, count: number | undefined, arg?: string): void {
		const n = count ?? 1;
		const cur = this.buf.cursor;
		const lines = [...this.buf.lines];
		const L = lines[cur.line] ?? "";

		switch (key) {
			case "i":
				this.enterInsert(false, n);
				return;
			case "a":
				if (L.length > 0) this.buf.setCursor({ line: cur.line, col: cur.col + 1 });
				this.enterInsert(false, n);
				return;
			case "I":
				this.buf.setCursor({ line: cur.line, col: firstNonBlank(L) });
				this.enterInsert(false, n);
				return;
			case "A":
				this.buf.setCursor({ line: cur.line, col: L.length });
				this.enterInsert(false, n);
				return;
			case "o":
			case "O": {
				const indent = /^\s*/.exec(L)?.[0] ?? "";
				const at = key === "o" ? cur.line + 1 : cur.line;
				lines.splice(at, 0, indent);
				this.buf.edit(lines, { line: at, col: indent.length });
				this.enterInsert(true);
				return;
			}
			case "p":
			case "P":
				this.paste(key === "p", n);
				return;
			case "J":
				this.joinLines(cur.line, Math.max(1, (count ?? 2) - 1));
				return;
			case "v":
			case "V":
				this.enterVisual(key === "V");
				return;
			case "gv": {
				const last = this.lastVisual;
				if (!last) return;
				this.enterVisual(last.linewise, last.anchor);
				this.buf.setCursor(last.cursor);
				return;
			}
			case "~": {
				if (L.length === 0) return;
				const end = Math.min(L.length, cur.col + n);
				lines[cur.line] = L.slice(0, cur.col) + swapCase(L.slice(cur.col, end)) + L.slice(end);
				this.buf.edit(lines, { line: cur.line, col: Math.min(end, L.length - 1) });
				return;
			}
			case "r": {
				if (arg === undefined || cur.col + n > L.length) return;
				lines[cur.line] = L.slice(0, cur.col) + arg.repeat(n) + L.slice(cur.col + n);
				this.buf.edit(lines, { line: cur.line, col: cur.col + n - 1 });
				return;
			}
			case "u":
				this.undoRedo(n, false);
				return;
			case ".":
				this.repeatLastChange(count);
				return;
		}
	}

	/** Join `times` following lines onto `line` (J). */
	private joinLines(line: number, times: number): void {
		const lines = [...this.buf.lines];
		let col = -1;
		for (let k = 0; k < times && line + 1 < lines.length; k++) {
			const a = lines[line]!;
			const b = lines[line + 1]!.replace(/^\s+/, "");
			const sep = a.length === 0 || /\s$/.test(a) || b.length === 0 || b.startsWith(")") ? "" : " ";
			col = a.length;
			lines.splice(line, 2, a + sep + b);
		}
		if (col >= 0) this.buf.edit(lines, { line, col });
	}

	// ---- visual mode --------------------------------------------------------

	private enterVisual(linewise: boolean, anchor?: Pos): void {
		const lines = this.buf.lines;
		const a = anchor ?? this.buf.cursor;
		const line = Math.min(a.line, lines.length - 1);
		this.vis = { anchor: { line, col: Math.min(a.col, Math.max(0, (lines[line] ?? "").length - 1)) }, linewise };
		this.mode = "visual";
	}

	private exitVisual(): void {
		if (this.vis) this.lastVisual = { ...this.vis, cursor: this.buf.cursor };
		this.vis = null;
		if (this.mode === "visual") this.mode = "normal";
		this.clampNormal();
	}

	/** The current selection: charwise offsets [start, end) or linewise line indices. */
	private visualRange(): Range {
		const cur = this.buf.cursor;
		const lines = this.buf.lines;
		const vis = this.vis ?? { anchor: cur, linewise: false };
		const aLine = Math.min(vis.anchor.line, lines.length - 1);
		if (vis.linewise) return { kind: "line", start: Math.min(aLine, cur.line), end: Math.max(aLine, cur.line) };
		const doc = this.doc();
		const a = doc.toOffset({ line: aLine, col: Math.min(vis.anchor.col, (lines[aLine] ?? "").length) });
		const b = doc.toOffset(cur);
		return { kind: "char", start: Math.min(a, b), end: Math.min(Math.max(a, b) + 1, doc.length) };
	}

	private visualLineRange(): Range {
		const r = this.visualRange();
		if (r.kind === "line") return r;
		const doc = this.doc();
		return { kind: "line", start: doc.toPos(r.start).line, end: doc.toPos(Math.max(r.start, r.end - 1)).line };
	}

	private visualObject(obj: TextObj, count: number | undefined): void {
		const vis = this.vis;
		if (!vis) return;
		const r = this.textObject(obj, count);
		if (!r) return;
		if (r.kind === "line") {
			vis.linewise = true;
			vis.anchor = { line: r.start, col: 0 };
			this.buf.setCursor({ line: r.end, col: 0 });
			return;
		}
		if (r.end <= r.start) return;
		const doc = this.doc();
		vis.anchor = doc.toPos(r.start);
		this.buf.setCursor(doc.toPos(r.end - 1));
	}

	private doVisual(key: string, arg?: string): void {
		const vis = this.vis;
		if (!vis) return;
		switch (key) {
			case "o":
			case "O": {
				const a = vis.anchor;
				vis.anchor = this.buf.cursor;
				this.buf.setCursor(a);
				return;
			}
			case "v":
			case "V":
				if (vis.linewise === (key === "V")) this.exitVisual();
				else vis.linewise = key === "V";
				return;
		}

		const range = this.visualRange();
		const lineRange = this.visualLineRange();
		this.exitVisual();
		const OPS: Record<string, [Op, Range]> = {
			d: ["d", range],
			x: ["d", range],
			X: ["d", lineRange],
			D: ["d", lineRange],
			y: ["y", range],
			Y: ["y", lineRange],
			c: ["c", range],
			s: ["c", range],
			C: ["c", lineRange],
			S: ["c", lineRange],
			R: ["c", lineRange],
			u: ["gu", range],
			gu: ["gu", range],
			U: ["gU", range],
			gU: ["gU", range],
			"~": ["g~", range],
			"g~": ["g~", range],
		};
		const op = OPS[key];
		if (op) {
			this.applyOp(op[0], op[1]);
			return;
		}
		switch (key) {
			case "J":
				if (lineRange.kind === "line") this.joinLines(lineRange.start, Math.max(1, lineRange.end - lineRange.start));
				return;
			case "r":
				if (arg !== undefined) this.replaceRange(range, arg);
				return;
			case "p":
			case "P":
				this.visualPaste(range, key === "p");
				return;
		}
	}

	/** Visual r: replace every character in the selection with `ch`. */
	private replaceRange(range: Range, ch: string): void {
		const lines = [...this.buf.lines];
		if (range.kind === "line") {
			for (let l = range.start; l <= range.end; l++) lines[l] = ch.repeat((lines[l] ?? "").length);
			this.buf.edit(lines, { line: range.start, col: 0 });
			return;
		}
		const doc = new Doc(lines);
		const t = doc.text;
		const mid = t.slice(range.start, range.end).replace(/[^\n]/g, ch);
		this.setText2(t.slice(0, range.start) + mid + t.slice(range.end), range.start);
	}

	/** Visual p/P: replace the selection with the register. p also yanks the replaced text. */
	private visualPaste(range: Range, swap: boolean): void {
		const { text, linewise } = this.reg.get();
		if (!text) return;
		const lines = [...this.buf.lines];
		if (range.kind === "line") {
			const removed = lines.slice(range.start, range.end + 1).join("\n");
			const ins = (linewise ? text.replace(/\n$/, "") : text).split("\n");
			lines.splice(range.start, range.end - range.start + 1, ...ins);
			this.buf.edit(lines, { line: range.start, col: firstNonBlank(lines[range.start] ?? "") });
			if (swap) this.reg.set(removed, true);
			return;
		}
		const t = new Doc(lines).text;
		const removed = t.slice(range.start, range.end);
		const ins = linewise ? `\n${text}` : text;
		const cursor = linewise ? range.start + 1 : ins.includes("\n") ? range.start : range.start + ins.length - 1;
		this.setText2(t.slice(0, range.start) + ins + t.slice(range.end), cursor);
		if (swap && removed) this.reg.set(removed, false);
	}

	/** Undo/redo, then put the cursor at the start of the changed text (like vim). */
	private undoRedo(n: number, redo: boolean): void {
		const before = this.getText();
		for (let k = 0; k < n; k++) if (!(redo ? this.buf.redo() : this.buf.undo())) break;
		const after = this.getText();
		if (before === after) return;
		let i = 0;
		while (i < before.length && i < after.length && before[i] === after[i]) i++;
		this.buf.setCursor(new Doc(this.buf.lines).toPos(i));
	}

	private paste(after: boolean, n: number): void {
		const { text, linewise } = this.reg.get();
		if (!text) return;
		const cur = this.buf.cursor;
		const lines = [...this.buf.lines];
		if (linewise) {
			const block = text.replace(/\n$/, "").split("\n");
			const ins: string[] = [];
			for (let k = 0; k < n; k++) ins.push(...block);
			const at = after ? cur.line + 1 : cur.line;
			lines.splice(at, 0, ...ins);
			this.buf.edit(lines, { line: at, col: firstNonBlank(lines[at] ?? "") });
			return;
		}
		const ins = text.repeat(n);
		const L = lines[cur.line] ?? "";
		const col = after && L.length > 0 ? cur.col + 1 : cur.col;
		const doc = new Doc(lines);
		const o = doc.toOffset({ line: cur.line, col });
		const t = doc.text;
		this.setText2(t.slice(0, o) + ins + t.slice(o), ins.includes("\n") ? o : o + ins.length - 1);
	}

	private repeatLastChange(count: number | undefined): void {
		const dot = this.dot;
		if (!dot) return;
		const cmd = count !== undefined ? { ...dot.cmd, count } : dot.cmd;
		this.replaying = true;
		try {
			this.run(cmd);
			if (this.mode === "insert") {
				for (const k of dot.insertKeys) super.handleInput(k);
				this.exitInsert();
			}
		} finally {
			this.replaying = false;
		}
	}

	// ---- modes --------------------------------------------------------------

	/** `edited`: the command already pushed an undo snapshot (c, o, O). `repeat`: count for i/a/I/A. */
	private enterInsert(edited: boolean, repeat = 1): void {
		if (!edited) this.buf.pushUndo();
		this.session = { mark: this.buf.undoDepth, startText: this.getText(), pure: !edited, repeat };
		this.mode = "insert";
	}

	private exitInsert(): void {
		const s = this.session;
		this.session = null;
		this.mode = "normal";

		const keys = this.recording ?? (this.replaying ? this.dot?.insertKeys : undefined);
		if (s && keys && s.repeat > 1) {
			for (let k = 1; k < s.repeat; k++) for (const key of keys) super.handleInput(key);
		}
		if (this.recording && this.dot && !this.replaying) this.dot.insertKeys = this.recording;
		this.recording = null;

		if (s) {
			// Collapse everything typed in this insert session into a single undo step.
			this.buf.truncateUndo(s.mark);
			const changed = this.getText() !== s.startText;
			if (s.pure && !changed && this.buf.undoDepth === s.mark) this.buf.truncateUndo(s.mark - 1);
			if (changed) this.buf.clearRedo();
		}

		const c = this.buf.cursor;
		if (c.col > 0) this.buf.setCursor({ line: c.line, col: c.col - 1 });
		this.wantCol = this.buf.cursor.col;
		this.tui.requestRender();
	}

	/** In normal mode the cursor sits on a character, never past the end of the line. */
	private clampNormal(): void {
		const c = this.buf.cursor;
		const len = (this.buf.lines[c.line] ?? "").length;
		const max = Math.max(0, len - 1);
		if (c.col > max) this.buf.setCursor({ line: c.line, col: max });
	}

	// ---- rendering ----------------------------------------------------------

	/** Cursor shape currently sent to the terminal (DECSCUSR), to avoid re-sending it every frame. */
	private cursorShape: string | null = null;

	/** Bar cursor in insert mode, block cursor in normal/visual mode (same codes as the zsh vi-mode setup). */
	private syncCursorShape(): void {
		const shape = this.mode === "insert" ? CURSOR_BAR : CURSOR_BLOCK;
		if (shape === this.cursorShape) return;
		this.cursorShape = shape;
		this.tui.terminal?.write?.(shape);
	}

	render(width: number): string[] {
		this.syncCursorShape();
		const lines = super.render(width);
		if (lines.length === 0) return lines;
		const name =
			this.mode === "insert" ? "INSERT" : this.mode === "visual" ? (this.vis?.linewise ? "V-LINE" : "VISUAL") : "NORMAL";
		const label = ` ${name}${this.pending ? ` ${this.pending}` : ""} `;
		const last = lines.length - 1;
		if (visibleWidth(lines[last]!) >= label.length) {
			lines[last] = truncateToWidth(lines[last]!, width - label.length, "") + label;
		}
		return lines;
	}
}

const CURSOR_BLOCK = "\x1b[2 q";
const CURSOR_BAR = "\x1b[5 q";
const CURSOR_DEFAULT = "\x1b[0 q";

function swapCase(s: string): string {
	let out = "";
	for (const ch of s) {
		const up = ch.toUpperCase();
		out += ch === up ? ch.toLowerCase() : up;
	}
	return out;
}

export default function (pi: ExtensionAPI) {
	// Put the terminal's default cursor shape back when pi exits (registered once, even across /reload).
	const g = globalThis as { __piVimCursorReset?: boolean };
	if (!g.__piVimCursorReset) {
		g.__piVimCursorReset = true;
		process.once("exit", () => {
			if (process.stdout.isTTY) process.stdout.write(CURSOR_DEFAULT);
		});
	}
	pi.on("session_start", (_event, ctx) => {
		ctx.ui.setEditorComponent((tui, theme, kb) => new VimEditor(tui, theme, kb, () => ctx.ui.theme));
	});
}
