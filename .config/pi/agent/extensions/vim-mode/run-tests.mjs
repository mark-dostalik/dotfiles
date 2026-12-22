// Runs vim.test.ts with jiti, resolving pi packages from the Homebrew install.
import { execSync } from "node:child_process";
import { createRequire } from "node:module";
import { join } from "node:path";

const root = join(execSync("brew --prefix pi-coding-agent").toString().trim(), "libexec/lib/node_modules/@earendil-works/pi-coding-agent");
const require = createRequire(join(root, "package.json"));
const { createJiti } = require("jiti");
const jiti = createJiti(import.meta.url, {
	alias: {
		"@earendil-works/pi-coding-agent": root,
		"@earendil-works/pi-tui": join(root, "node_modules/@earendil-works/pi-tui"),
	},
});
await jiti.import(new URL("./vim.test.ts", import.meta.url).pathname);
