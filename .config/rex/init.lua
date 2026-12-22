-- New machine setup, after installing Rex and copying ~/.config/rex:
--   1. Turn on Remote Control (Settings → General). Every `rex do …` needs it.
--   2. Apply the settings: `rex do apply_settings` (or "Apply My Settings").

local P = "ctrl+a>"
local function bind(key, action, args)
	rex.bind(P .. key, action, args)
end

-- ctrl+a ctrl+a sends a literal ctrl+a to the program (tmux: bind C-a send-prefix)
bind("ctrl+a", "pane.send_key", { key = "ctrl+a" })

-- ctrl+[ sends a plain Escape. Rex otherwise encodes it as CSI u (ESC [91;5u),
-- which zsh's vi mode reads as Esc followed by commands ending in `u` (undo)
rex.bind("ctrl+[", "pane.send_key", { key = "escape" })

------------------------------------------------------------------------
-- Tabs
------------------------------------------------------------------------
bind("c", "client.tab.new")
bind("n", "client.tab.next")
bind("p", "client.tab.previous")
bind("a", "client.navigate.back")
bind(",", "client.tab.rename")
bind("shift+7", "client.tab.close")
bind("shift+,", "client.tab.move.backward")
bind("shift+.", "client.tab.move.forward")

for i = 1, 9 do
	bind(tostring(i), "client.tab.goto", { index = i })
end

------------------------------------------------------------------------
-- Panes
------------------------------------------------------------------------
bind("\\", "pane.split", { direction = "right" })
bind("-", "pane.split", { direction = "down" })

local dirs = { h = "left", j = "down", k = "up", l = "right" }
for key, dir in pairs(dirs) do
	bind(key, "pane.focus", { direction = dir })
end

bind("z", "pane.zoom")
bind("x", "pane.close")
bind("shift+1", "pane.move_to_new_tab")
bind("]", "pane.paste")
bind("[", "pane.copy_mode.enter")

-- ctrl+a y copies the focused pane's working directory to the clipboard.
-- Uses the directory the shell reported (OSC 7), else the foreground
-- process's cwd.
local function url_decode(s)
	return (s:gsub("%%(%x%x)", function(h)
		return string.char(tonumber(h, 16))
	end))
end
rex.action({
	name = "copy_pwd",
	title = "Copy Working Directory",
	category = "Panes",
	run = function(ctx)
		local term = "com.superlogical.terminal"
		local dir
		local r = rex.block.call(term, "pwd", {})
		if r and r.pwd then
			dir = r.pwd:match("^file://[^/]*(/.*)$")
			dir = dir and url_decode(dir) or r.pwd
		else
			local p = rex.block.call(term, "process", {})
			dir = p and p.foreground and p.foreground.cwd
		end
		if not dir then
			error("no working directory known for this pane")
		end
		rex.exec({ "/usr/bin/pbcopy" }, { stdin = dir })
	end,
})
bind("y", "copy_pwd")

-- The first press resizes and enters a "resize" mode where H/J/K/L keep
-- resizing without the prefix. Escape, Enter or q leaves it.
rex.mode("resize", { exclusive = true })
rex.action({
	name = "resize_repeat",
	title = "Resize Pane and Keep Resizing",
	category = "Panes",
	args = { direction = "string" },
	run = function(ctx, args)
		rex.client.queue("pane.resize", { direction = args.direction })
		rex.client.queue("client.mode.enter", { name = "resize" })
	end,
})
for key, dir in pairs(dirs) do
	bind("shift+" .. key, "resize_repeat", { direction = dir })
	rex.bind("resize/shift+" .. key, "pane.resize", { direction = dir })
	rex.bind("resize/" .. key, "pane.resize", { direction = dir })
end
rex.bind("resize/enter", "client.mode.exit")
rex.bind("resize/q", "client.mode.exit")
rex.bind("resize/=", "pane.balance")

------------------------------------------------------------------------
-- Sessions
------------------------------------------------------------------------
bind("t", "session.switch")
bind("o", "session.previous")
bind("shift+x", "session.close")
bind("shift+4", "session.rename")
------------------------------------------------------------------------
-- Misc
------------------------------------------------------------------------
bind("shift+r", "client.config.reload")
bind("s", "client.sidebar.toggle")
bind("shift+s", "client.sidebar.activity.toggle")

------------------------------------------------------------------------
-- App settings
------------------------------------------------------------------------
local settings = {
	{ "client.setting.interface.panes.headers", "hidden" },
	{ "client.setting.terminal.keyboard.sequence_hints", false },
	{ "client.setting.interface.toolbar.layout", "left" },
	{ "client.setting.interface.animation.style", "off" },
	{ "client.setting.terminal.typography.size", 14 },
	{ "client.setting.terminal.typography.font", "Hack Nerd Font Mono" },
}

local theme_file = os.getenv("HOME") .. "/.config/rex/catppuccin-mocha"
local function installed_catppuccin()
	local r = rex.exec({
		"/bin/sh",
		"-c",
		"/usr/bin/defaults export com.superlogical.rex - 2>/dev/null"
			.. " | /usr/bin/plutil -extract 'Workspace\\.customThemes' raw -o - - 2>/dev/null"
			.. " | /usr/bin/base64 -D 2>/dev/null",
	})
	local themes = r.stdout or ""
	for name in themes:gmatch('"name"%s*:%s*"([^"]*)"') do
		if name:lower():gsub("%s+", "-") == "catppuccin-mocha" then
			return name
		end
	end
	return nil
end

rex.action({
	name = "apply_settings",
	title = "Apply My Settings",
	category = "Settings",
	run = function()
		for _, s in ipairs(settings) do
			rex.client.queue(s[1], { value = s[2] })
		end
		local theme = installed_catppuccin()
		if theme then
			rex.client.queue("client.setting.themes.dark.palette", { value = theme })
		else
			rex.client.queue("client.theme.import", { path = theme_file })
		end
	end,
})
