/**
 * Pure vim motion / text-object logic. No pi dependencies, so it can be unit tested.
 *
 * Positions are either {line, col} (logical lines, UTF-16 columns) or absolute
 * offsets into the text formed by joining lines with "\n".
 */

export type Pos = { line: number; col: number };

/** Charwise range of offsets [start, end) or linewise range of line indices [start, end] (inclusive). */
export type Range = { kind: "char"; start: number; end: number } | { kind: "line"; start: number; end: number };

export class Doc {
	readonly text: string;
	private readonly lineStarts: number[];

	constructor(readonly lines: string[]) {
		this.text = lines.join("\n");
		this.lineStarts = [];
		let off = 0;
		for (const l of lines) {
			this.lineStarts.push(off);
			off += l.length + 1;
		}
	}

	get length(): number {
		return this.text.length;
	}

	lineStart(line: number): number {
		return this.lineStarts[line] ?? 0;
	}

	toOffset(p: Pos): number {
		return this.lineStart(p.line) + p.col;
	}

	toPos(offset: number): Pos {
		const o = Math.max(0, Math.min(offset, this.text.length));
		let lo = 0;
		let hi = this.lineStarts.length - 1;
		while (lo < hi) {
			const mid = (lo + hi + 1) >> 1;
			if (this.lineStarts[mid]! <= o) lo = mid;
			else hi = mid - 1;
		}
		return { line: lo, col: o - this.lineStarts[lo]! };
	}

	/** True if offset `o` is the start of an empty line. */
	isEmptyLineAt(o: number): boolean {
		const t = this.text;
		return (o === t.length || t[o] === "\n") && (o === 0 || t[o - 1] === "\n");
	}
}

// ---------------------------------------------------------------------------
// Character classes

/** 0 = whitespace (incl. newline), 1 = word chars, 2 = punctuation. With `big`, any non-blank is 1. */
export function charClass(ch: string | undefined, big: boolean): number {
	if (ch === undefined || /\s/.test(ch)) return 0;
	if (big) return 1;
	return /[\p{L}\p{N}_]/u.test(ch) ? 1 : 2;
}

export function firstNonBlank(line: string): number {
	const m = /\S/.exec(line);
	return m ? m.index : Math.max(0, line.length);
}

export function isBlankLine(line: string): boolean {
	return /^\s*$/.test(line);
}

// ---------------------------------------------------------------------------
// Word motions (offset based)

/** `w` / `W` */
export function wordForward(doc: Doc, o: number, big: boolean): number {
	const t = doc.text;
	const n = t.length;
	if (o >= n) return n;
	const cls = (i: number) => charClass(t[i], big);
	const c = cls(o);
	if (c !== 0) while (o < n && cls(o) === c) o++;
	while (o < n && cls(o) === 0) {
		if (t[o] === "\n") {
			o++;
			if (doc.isEmptyLineAt(o)) return o;
			continue;
		}
		o++;
	}
	return o;
}

/** `e` / `E` */
export function wordEnd(doc: Doc, o: number, big: boolean): number {
	const t = doc.text;
	const n = t.length;
	const cls = (i: number) => charClass(t[i], big);
	o++;
	while (o < n && cls(o) === 0) o++;
	if (o >= n) return Math.max(0, n - 1);
	const c = cls(o);
	while (o + 1 < n && cls(o + 1) === c) o++;
	return o;
}

/** `b` / `B` */
export function wordBackward(doc: Doc, o: number, big: boolean): number {
	const t = doc.text;
	const cls = (i: number) => charClass(t[i], big);
	if (o <= 0) return 0;
	o--;
	while (o > 0 && cls(o) === 0) {
		if (doc.isEmptyLineAt(o)) return o;
		o--;
	}
	if (cls(o) === 0) return o;
	const c = cls(o);
	while (o > 0 && cls(o - 1) === c) o--;
	return o;
}

/** `ge` / `gE` */
export function wordEndBackward(doc: Doc, o: number, big: boolean): number {
	const t = doc.text;
	const cls = (i: number) => charClass(t[i], big);
	const c = cls(o);
	if (c !== 0) while (o > 0 && cls(o - 1) === c) o--;
	if (o <= 0) return 0;
	o--;
	while (o > 0 && cls(o) === 0) {
		if (doc.isEmptyLineAt(o)) return o;
		o--;
	}
	return o;
}

// ---------------------------------------------------------------------------
// In-line character search (f F t T)

export type FindKind = "f" | "F" | "t" | "T";

/** Returns the target column, or -1 if not found. `repeat` is true for `;` / `,` (t/T skip adjacent match). */
export function findInLine(line: string, col: number, kind: FindKind, ch: string, count: number, repeat = false): number {
	const forward = kind === "f" || kind === "t";
	const till = kind === "t" || kind === "T";
	let i = col;
	if (till && repeat) i += forward ? 1 : -1;
	for (let k = 0; k < count; k++) {
		i = forward ? line.indexOf(ch, i + 1) : i - 1 < 0 ? -1 : line.lastIndexOf(ch, i - 1);
		if (i < 0) return -1;
	}
	if (till) i += forward ? -1 : 1;
	return i;
}

// ---------------------------------------------------------------------------
// Bracket matching (%)

const PAIRS: Record<string, [string, string, boolean]> = {
	"(": ["(", ")", true],
	")": ["(", ")", false],
	"[": ["[", "]", true],
	"]": ["[", "]", false],
	"{": ["{", "}", true],
	"}": ["{", "}", false],
};

/** `%`: find bracket at/after cursor on the current line and return the offset of its match, or -1. */
export function matchPair(doc: Doc, o: number): number {
	const t = doc.text;
	let i = o;
	while (i < t.length && t[i] !== "\n" && !(t[i]! in PAIRS)) i++;
	const info = PAIRS[t[i] ?? ""];
	if (!info) return -1;
	const [open, close, isOpen] = info;
	let depth = 0;
	if (isOpen) {
		for (let j = i + 1; j < t.length; j++) {
			if (t[j] === open) depth++;
			else if (t[j] === close) {
				if (depth === 0) return j;
				depth--;
			}
		}
	} else {
		for (let j = i - 1; j >= 0; j--) {
			if (t[j] === close) depth++;
			else if (t[j] === open) {
				if (depth === 0) return j;
				depth--;
			}
		}
	}
	return -1;
}

// ---------------------------------------------------------------------------
// Text objects

/** iw / aw / iW / aW */
export function wordObject(doc: Doc, o: number, big: boolean, around: boolean): Range | null {
	const p = doc.toPos(o);
	const L = doc.lines[p.line] ?? "";
	if (L.length === 0) return null;
	const col = Math.min(p.col, L.length - 1);
	const cls = (i: number) => charClass(L[i], big);
	const c = cls(col);
	let s = col;
	let e = col + 1;
	while (s > 0 && cls(s - 1) === c) s--;
	while (e < L.length && cls(e) === c) e++;
	if (around) {
		if (c === 0) {
			if (e < L.length) {
				const c2 = cls(e);
				while (e < L.length && cls(e) === c2) e++;
			}
		} else {
			let e2 = e;
			while (e2 < L.length && cls(e2) === 0) e2++;
			if (e2 > e) e = e2;
			else while (s > 0 && cls(s - 1) === 0) s--;
		}
	}
	const base = doc.lineStart(p.line);
	return { kind: "char", start: base + s, end: base + e };
}

/** i" / a" / i' / a' / i` / a` — within the current line, like vim. */
export function quoteObject(doc: Doc, o: number, q: string, around: boolean): Range | null {
	const p = doc.toPos(o);
	const L = doc.lines[p.line] ?? "";
	const quotes: number[] = [];
	for (let i = 0; i < L.length; i++) if (L[i] === q && L[i - 1] !== "\\") quotes.push(i);
	let a = -1;
	let b = -1;
	for (let k = 0; k + 1 < quotes.length; k += 2) {
		const qa = quotes[k]!;
		const qb = quotes[k + 1]!;
		if ((qa <= p.col && p.col <= qb) || qa > p.col) {
			a = qa;
			b = qb;
			break;
		}
	}
	if (a < 0) return null;
	let s: number;
	let e: number;
	if (around) {
		s = a;
		e = b + 1;
		let e2 = e;
		while (e2 < L.length && /\s/.test(L[e2]!)) e2++;
		if (e2 > e) e = e2;
		else while (s > 0 && /\s/.test(L[s - 1]!)) s--;
	} else {
		s = a + 1;
		e = b;
	}
	const base = doc.lineStart(p.line);
	return { kind: "char", start: base + s, end: base + e };
}

/** i( a( i[ a[ i{ a{ i< a< (and aliases). Spans lines. */
export function bracketObject(
	doc: Doc,
	o: number,
	open: string,
	close: string,
	around: boolean,
	count: number,
): Range | null {
	const t = doc.text;
	const findOpen = (from: number): number => {
		let depth = 0;
		for (let i = from; i >= 0; i--) {
			if (t[i] === close) depth++;
			else if (t[i] === open) {
				if (depth === 0) return i;
				depth--;
			}
		}
		return -1;
	};
	let openIdx: number;
	if (t[o] === open) openIdx = o;
	else if (t[o] === close) openIdx = findOpen(o - 1);
	else openIdx = findOpen(o - 1);
	for (let k = 1; k < count && openIdx >= 0; k++) openIdx = findOpen(openIdx - 1);
	if (openIdx < 0) return null;

	let closeIdx = -1;
	let depth = 0;
	for (let i = openIdx + 1; i < t.length; i++) {
		if (t[i] === open) depth++;
		else if (t[i] === close) {
			if (depth === 0) {
				closeIdx = i;
				break;
			}
			depth--;
		}
	}
	if (closeIdx < 0) return null;

	if (around) return { kind: "char", start: openIdx, end: closeIdx + 1 };

	let s = openIdx + 1;
	let e = closeIdx;
	if (t[s] === "\n") {
		const k = t.lastIndexOf("\n", e - 1);
		if (k >= s && /^[ \t]*$/.test(t.slice(k + 1, e))) {
			// Block form: "{\n ... \n  }" -> operate linewise on the inner lines.
			if (k === s) return { kind: "char", start: s, end: s };
			return { kind: "line", start: doc.toPos(s + 1).line, end: doc.toPos(k).line };
		}
		s++;
	}
	return { kind: "char", start: s, end: e };
}

/** ip / ap — linewise. */
export function paragraphObject(doc: Doc, line: number, around: boolean): Range {
	const lines = doc.lines;
	const blank = (i: number) => isBlankLine(lines[i] ?? "");
	const b = blank(line);
	let s = line;
	let e = line;
	while (s > 0 && blank(s - 1) === b) s--;
	while (e < lines.length - 1 && blank(e + 1) === b) e++;
	if (around) {
		let e2 = e;
		while (e2 < lines.length - 1 && blank(e2 + 1) !== b) e2++;
		if (e2 > e && !b) {
			// include trailing blank lines
			e = e2;
		} else if (b) {
			e = e2;
		} else {
			while (s > 0 && blank(s - 1)) s--;
		}
	}
	return { kind: "line", start: s, end: e };
}
