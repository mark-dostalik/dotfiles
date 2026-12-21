hs.autoLaunch(true)

-- Maximize application windows when they open.
-- A dedicated filter restricted to standard windows keeps transient system
-- HUDs (the volume/brightness on-screen display, notifications, Spotlight,
-- etc.) from being grabbed and flung around the screen.
local maximizeFilter = hs.window.filter.new(false):setDefaultFilter({ allowRoles = "AXStandardWindow" })

maximizeFilter:subscribe(hs.window.filter.windowCreated, function(win)
	if win:isStandard() then
		win:maximize()
	end
end)

hs.loadSpoon("FnMate")

-- Cmd+Shift+V -> Cmd+Option+Shift+V (macOS "Paste and Match Style").
plainPasteTap = hs.eventtap
	.new({ hs.eventtap.event.types.keyDown, hs.eventtap.event.types.keyUp }, function(event)
		if event:getKeyCode() ~= hs.keycodes.map["v"] then
			return false
		end
		local flags = event:getFlags()
		if flags.cmd and flags.shift and not flags.alt and not flags.ctrl then
			event:setFlags({ cmd = true, shift = true, alt = true })
		end
		return false
	end)
	:start()

-- 1. Remap Dictation key (0xC000000CF) to Keyboard Brightness Down (0xFF00000009)
-- 2. Remap Do Not Disturb key (0x10000009B) to Keyboard Brightness Up (0xFF00000008)
-- 3. Remap Caps Lock (0x700000039) to Left Control (0x7000000E0)
local json = [[
{
  "UserKeyMapping": [
    {
      "HIDKeyboardModifierMappingSrc": 0xC000000CF,
      "HIDKeyboardModifierMappingDst": 0xFF00000009
    },
    {
      "HIDKeyboardModifierMappingSrc": 0x10000009B,
      "HIDKeyboardModifierMappingDst": 0xFF00000008
    },
    {
      "HIDKeyboardModifierMappingSrc": 0x700000039,
      "HIDKeyboardModifierMappingDst": 0x7000000E0
    }
  ]
}
]]
hs.task
	.new("/usr/bin/hidutil", nil, {
		"property",
		"--set",
		json,
	})
	:start()
