/**
 * End-to-end tests driving the real pi-tui editor.
 * Run: node ~/.config/pi/agent/extensions/vim-mode/run-tests.mjs
 *
 * Notation: "|" marks the cursor in input and expected output.
 * Keys: <Esc>, <C-r> are special; everything else is typed literally.
 */

// Don't touch the real clipboard during tests.
Object.defineProperty(process, "platform", { value: "test" });

const { KeybindingsManager } = await import("@earendil-works/pi-coding-agent/dist/core/keybindings.js");
const { VimEditor } = await import("./index.ts");

const written: string[] = [];
let hardwareCursor = false;
const tui = {
	requestRender() {},
	setShowHardwareCursor(v: boolean) {
		hardwareCursor = v;
	},
	terminal: { rows: 40, columns: 100, write: (s: string) => written.push(s) },
};
const theme = { borderColor: (s: string) => s, selectList: {} };
const kb = new KeybindingsManager();

function make(input: string) {
	// biome-ignore lint/suspicious/noExplicitAny: test access
	const piTheme = { bg: (_c: string, t: string) => `<${t}>` };
	const ed: any = new VimEditor(tui as any, theme as any, kb as any, () => piTheme as any);
	const idx = input.indexOf("|");
	const before = input.slice(0, idx).split("\n");
	ed.setText(input.replace("|", ""));
	ed.state.cursorLine = before.length - 1;
	ed.state.cursorCol = before[before.length - 1]!.length;
	ed.mode = "normal";
	ed.undoStack.clear();
	return ed;
}

function feed(ed: any, keys: string) {
	const tokens = keys.match(/<Esc>|<C-r>|[\s\S]/gu) ?? [];
	for (const t of tokens) ed.handleInput(t === "<Esc>" ? "\x1b" : t === "<C-r>" ? "\x12" : t);
}

function show(ed: any): string {
	const lines = [...ed.state.lines];
	const { cursorLine: l, cursorCol: c } = ed.state;
	lines[l] = lines[l].slice(0, c) + "|" + lines[l].slice(c);
	return lines.join("\n");
}

let pass = 0;
let fail = 0;
function t(input: string, keys: string, expected: string, mode: "normal" | "insert" = "normal") {
	const ed = make(input);
	feed(ed, keys);
	const got = show(ed);
	if (got === expected && ed.mode === mode) pass++;
	else {
		fail++;
		console.log(`FAIL ${JSON.stringify(input)} + ${JSON.stringify(keys)}\n  expected ${JSON.stringify(expected)} (${mode})\n  got      ${JSON.stringify(got)} (${ed.mode})`);
	}
}

// --- motions
t("|foo bar baz", "w", "foo |bar baz");
t("|foo bar baz", "2w", "foo bar |baz");
t("|foo.bar baz", "w", "foo|.bar baz");
t("|foo.bar baz", "W", "foo.bar |baz");
t("foo bar |baz", "b", "foo |bar baz");
t("foo.bar |baz", "B", "|foo.bar baz");
t("|foo bar", "e", "fo|o bar");
t("|foo bar", "ee", "foo ba|r");
t("foo b|ar", "ge", "fo|o bar");
t("foo\n|bar", "b", "|foo\nbar");
t("fo|o\nbar", "w", "foo\n|bar");
t("foo|\n\nbar", "w", "foo\n|\nbar");
t("  fo|o", "0", "|  foo");
t("  fo|o", "^", "  |foo");
t("|foo bar", "$", "foo ba|r");
t("|a,b,c", "f,", "a|,b,c");
t("|a,b,c", "2f,", "a,b|,c");
t("|a,b,c", "f,;", "a,b|,c");
t("|a,b,c", "t,", "|a,b,c");
t("|a,b,c", "t,;", "a,|b,c");
t("a,b,|c", "F,", "a,b|,c");
t("a,b,|c", "T,", "a,b,|c");
t("|f(a(b)c)", "%", "f(a(b)c|)");
t("f(a(b)c|)", "%", "f|(a(b)c)");
t("|one\ntwo\nthree", "j", "one\n|two\nthree");
t("one\ntwo\nth|ree", "gg", "|one\ntwo\nthree");
t("|one\ntwo\nthree", "G", "one\ntwo\n|three");
t("|one\ntwo\nthree", "2G", "one\n|two\nthree");
t("long l|ine\nx\nanother", "jj", "long line\nx\nanothe|r");
t("lon|g\nx", "$j", "long\n|x");

// --- operators
t("foo b|ar baz", "diw", "foo | baz");
t("foo b|ar baz", "daw", "foo |baz");
t("foo bar b|az", "daw", "foo ba|r");
t("foo b|ar baz", "ciwqux<Esc>", "foo qu|x baz");
t("|foo bar", "dw", "|bar");
t("|foo bar", "d2w", "|");
t("|foo bar", "cwx<Esc>", "|x bar");
t("foo |bar\nbaz", "dw", "foo| \nbaz");
t("|foo bar", "de", "| bar");
t("|foo bar", "d$", "|");
t("foo |bar", "D", "foo| ");
t("foo |bar", "C!<Esc>", "foo |!");
t("a(b|c)d", "di(", "a(|)d");
t("a(b|c)d", "da(", "a|d");
t("a(b|c)d", "dib", "a(|)d");
t('say "he|llo" now', 'di"', 'say "|" now');
t('say "he|llo" now', 'da"', "say |now");
t('|say "hello"', 'ci"x<Esc>', 'say "|x"');
t("f(a(|b)c)", "d2i(", "f(|)");
t("fn {\n  a\n  |b\n}", "di{", "fn {\n|}");
t("x [1, |2]", "ci[z<Esc>", "x [|z]");
t("|one\ntwo\nthree", "dd", "|two\nthree");
t("|one\ntwo\nthree", "2dd", "|three");
t("one\n|two\nthree", "dj", "|one");
t("one\n|two\nthree", "dk", "|three");
t("one\n|two\nthree", "dG", "|one");
t("  on|e\ntwo", "cchi<Esc>", "  h|i\ntwo");
t("a\nb\n\nc|\nd", "dip", "a\nb\n|");
t("a\n|b\n\nc", "dap", "|c");
t("ab|cd", "x", "ab|d");
t("ab|cd", "3x", "a|b");
t("ab|cd", "X", "a|cd");
t("ab|cd", "sZ<Esc>", "ab|Zd");
t("ab|cd", "rZ", "ab|Zd");
t("ab|cd", "2rZ", "abZ|Z");
t("|abc", "~", "A|bc");
t("|abc def", "gUiw", "|ABC def");
t("|ABC", "guu", "|abc");
t("|one\n  two", "J", "one| two");

// --- insert commands
t("fo|o", "iX<Esc>", "fo|Xo");
t("fo|o", "aX<Esc>", "foo|X");
t("  fo|o", "IX<Esc>", "  |Xfoo");
t("fo|o", "AX<Esc>", "foo|X");
t("  fo|o", "oX<Esc>", "  foo\n  |X");
t("fo|o", "OX<Esc>", "|X\nfoo");
t("|", "3ia<Esc>", "aa|a");

// --- yank / paste
t("|foo bar", "yiwP", "fo|ofoo bar");
t("|foo bar", "yiw$p", "foo barfo|o");
t("|one\ntwo", "yyp", "one\n|one\ntwo");
t("|one\ntwo", "ddp", "two\n|one");
t("a|b", "xp", "a|b");
t("a|bc", "xp", "ac|b");

// --- undo / redo / dot
t("foo b|ar baz", "diwu", "foo |bar baz");
t("foo b|ar baz", "diwu<C-r>", "foo | baz");
t("fo|o", "iabc<Esc>u", "fo|o");
t("fo|o", "iabc<Esc>uu", "fo|o");
t("|a b c d", "dw.", "|c d");
t("|a b c d", "dw2.", "|d");
t("|x x x", "ciwy<Esc>w.", "y |y x");
t("|abc", "x.u", "|bc");

// --- misc
t("|foo", "d<Esc>w", "fo|o");
t("|foo", "dz", "|foo");

// --- visual mode
t("foo b|ar baz", "viwd", "foo | baz");
t("|foo bar", "veyP", "fo|ofoo bar");
t("|foo bar", "vlld", "| bar");
t("|one\ntwo\nthree", "Vjd", "|three");
t("|one\ntwo\nthree", "Vjy", "|one\ntwo\nthree");
t("|one\ntwo", "VjJ", "one| two");
t("|abc", "vlU", "|ABc");
t("|ABC", "vlu", "|abC");
t("|abc", "vl~", "|ABc");
t("foo |bar", "v$c!<Esc>", "foo |!");
t("foo |bar", "v$c!", "foo !|", "insert");
t("|ab cd", "vlrx", "|xx cd");
t("|one\ntwo", "yyjVp", "one\n|one");
t("|foo bar", "yiwwviwp", "foo fo|o");
t("|foo bar", "yiwwviwp0viwp", "ba|r foo");
t("a|bc", "vlod", "|a");
t("|abc", "v<Esc>", "|abc");
t("|abc", "vlv", "a|bc");
t("|abc\nx", "vlVd", "|x");
t("|abc def", "viw<Esc>gvd", "| def");
t("a\n|b\n\nc", "vipd", "|\nc");
t("f(a|b)", "vi(y", "f(|ab)");
t("|one two three", "v2ed", "| three");
t("|a\nb\nc", "VjS", "|\nc", "insert");
t("|ab\ncd", "vjd", "|d");
{
	const ed = make("|foo bar");
	feed(ed, "vll");
	const strip = (s: string) => s.replace(/\x1b_[^\x07]*\x07/g, "");
	const row = strip(ed.render(40)[1]).trim();
	const label = strip(ed.render(40).at(-1));
	feed(ed, "<Esc>");
	const after = strip(ed.render(40)[1]).trim();
	if (row === "<foo> bar" && label.includes("VISUAL") && after === "foo bar") pass++;
	else {
		fail++;
		console.log("FAIL highlight", JSON.stringify({ row, label, after }));
	}
}
{
	const ed = make("|one\n\nthree");
	feed(ed, "Vj");
	const strip = (s: string) => s.replace(/\x1b_[^\x07]*\x07/g, "");
	const rows = ed.render(40).slice(1, 4).map((r: string) => strip(r).trimEnd());
	if (rows[0] === "<one>" && rows[1] === "< >" && rows[2] === "three") pass++;
	else {
		fail++;
		console.log("FAIL line highlight", JSON.stringify(rows));
	}
}
{
	// wrapped line: highlight must land in the right visual rows
	const ed = make("|aaaa bbbb cccc dddd");
	feed(ed, "wwvlll");
	const strip = (s: string) => s.replace(/\x1b_[^\x07]*\x07/g, "");
	const rows = ed.render(12).slice(1, -1).map((r: string) => strip(r).trim());
	if (rows.join("|").includes("<cccc>")) pass++;
	else {
		fail++;
		console.log("FAIL wrapped highlight", JSON.stringify(rows));
	}
}

// --- cursor shape
{
	const ed = make("|foo");
	written.length = 0;
	ed.render(40); // normal -> block
	ed.render(40); // unchanged -> nothing sent
	feed(ed, "i");
	ed.render(40); // insert -> bar
	feed(ed, "<Esc>v");
	ed.render(40); // visual -> block
	const got = JSON.stringify(written);
	if (hardwareCursor && got === JSON.stringify(["\x1b[2 q", "\x1b[5 q", "\x1b[2 q"])) pass++;
	else {
		fail++;
		console.log("FAIL cursor shape", hardwareCursor, got);
	}
}

// --- history, kitty keys, submit
{
	const ed = make("|");
	ed.addToHistory("older");
	ed.addToHistory("newer");
	feed(ed, "k");
	const a = ed.getText();
	feed(ed, "k");
	const b = ed.getText();
	feed(ed, "j");
	const c = ed.getText();
	if (a === "newer" && b === "older" && c === "newer") pass++;
	else {
		fail++;
		console.log("FAIL history", a, b, c);
	}
}
{
	// Kitty CSI-u encoded "d", "i", "w"
	const ed = make("foo b|ar baz");
	for (const ch of "diw") ed.handleInput(`\x1b[${ch.charCodeAt(0)}u`);
	if (show(ed) === "foo | baz") pass++;
	else {
		fail++;
		console.log("FAIL kitty", show(ed));
	}
}
{
	const ed = make("hel|lo");
	let submitted = "";
	ed.onSubmit = (s: string) => {
		submitted = s;
	};
	ed.handleInput("\r");
	if (submitted === "hello") pass++;
	else {
		fail++;
		console.log("FAIL submit from normal", JSON.stringify(submitted));
	}
}
{
	const ed = make("|");
	let aborted = false;
	ed.onEscape = () => {
		aborted = true;
	};
	feed(ed, "d<Esc>");
	const afterPending = aborted;
	feed(ed, "<Esc>");
	if (!afterPending && aborted) pass++;
	else {
		fail++;
		console.log("FAIL escape passthrough", afterPending, aborted);
	}
}

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
