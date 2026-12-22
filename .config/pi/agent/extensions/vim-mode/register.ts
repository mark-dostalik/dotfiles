/**
 * Unnamed register backed by the macOS clipboard (like vim's clipboard=unnamedplus).
 * Linewise yanks are stored with a trailing "\n", which is also how a clipboard
 * value is recognised as linewise when pasting.
 */

import { spawnSync } from "node:child_process";

export type RegisterValue = { text: string; linewise: boolean };

const isMac = process.platform === "darwin";

export class Register {
	private value: RegisterValue = { text: "", linewise: false };

	set(text: string, linewise: boolean): void {
		if (linewise && !text.endsWith("\n")) text += "\n";
		this.value = { text, linewise };
		if (isMac) {
			try {
				spawnSync("pbcopy", { input: text, timeout: 1000 });
			} catch {
				// clipboard unavailable: internal register still works
			}
		}
	}

	get(): RegisterValue {
		if (!isMac) return this.value;
		try {
			const res = spawnSync("pbpaste", { encoding: "utf8", timeout: 1000 });
			if (res.status !== 0 || typeof res.stdout !== "string") return this.value;
			const clip = res.stdout.replace(/\r\n?/g, "\n").replace(/\t/g, "    ");
			if (clip === this.value.text) return this.value;
			return { text: clip, linewise: clip.endsWith("\n") };
		} catch {
			return this.value;
		}
	}
}
