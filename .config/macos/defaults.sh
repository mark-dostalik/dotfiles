#!/bin/bash

# macOS defaults configuration
# Run: ./defaults.sh
# Some changes require logout/restart to take effect

###############################################################################
# Output helpers                                                              #
###############################################################################

if [[ -t 1 && -z "${NO_COLOR:-}" ]]; then
  BOLD=$'\e[1m' DIM=$'\e[2m' GREEN=$'\e[32m' YELLOW=$'\e[33m' RESET=$'\e[0m'
else
  BOLD='' DIM='' GREEN='' YELLOW='' RESET=''
fi
MANUAL_STEPS=()
manual() { MANUAL_STEPS+=("$1"); }

# Ask for the administrator password upfront
sudo -v

# Keep-alive: update existing `sudo` time stamp until `defaults.sh` has finished
while true; do
  sudo -n true
  sleep 60
  kill -0 "$$" || exit
done 2>/dev/null &

###############################################################################
# Sound                                                                       #
###############################################################################

# Disable the sound effects on boot
sudo nvram StartupMute=%01

# Disable alert sound (e.g., Ctrl+C beep in terminal)
defaults write -g com.apple.sound.beep.volume -float 0

###############################################################################
# Scrolling                                                                   #
###############################################################################

# Clicking in the scroll bar jumps to the spot that's clicked
defaults write -g AppleScrollerPagingBehavior -bool true

###############################################################################
# Dock                                                                        #
###############################################################################

# Auto-hide the Dock
defaults write com.apple.dock autohide -bool true

# Set Dock icon size (pixels)
defaults write com.apple.dock tilesize -int 54

# Disable magnification
defaults write com.apple.dock magnification -bool false

# Only display currently running apps in Dock
defaults write com.apple.dock static-only -bool true

# Don't show recent applications
defaults write com.apple.dock show-recents -bool false

# Prefer tabs when opening documents (manual, fullscreen, always)
defaults write NSGlobalDomain AppleWindowTabbingMode -string "always"

# Disable all hot corners (1 = no action)
defaults write com.apple.dock wvous-tl-corner -int 1
defaults write com.apple.dock wvous-tr-corner -int 1
defaults write com.apple.dock wvous-bl-corner -int 1
defaults write com.apple.dock wvous-br-corner -int 1

###############################################################################
# Menu Bar                                                                    #
###############################################################################

# Hide Spotlight icon (legacy key + macOS 26+ status item key)
defaults -currentHost write com.apple.Spotlight MenuItemHidden -int 1
defaults write com.apple.Spotlight "NSStatusItem VisibleCC Item-0" -bool false

# Show Bluetooth icon (18 = show, 24 = hide)
defaults -currentHost write com.apple.controlcenter Bluetooth -int 18
defaults write com.apple.controlcenter "NSStatusItem VisibleCC Bluetooth" -bool true

# Hide Now Playing icon (8 = don't show)
defaults -currentHost write com.apple.controlcenter NowPlaying -int 8
defaults write com.apple.controlcenter "NSStatusItem VisibleCC NowPlaying" -bool false

# Show battery percentage
defaults -currentHost write com.apple.controlcenter BatteryShowPercentage -bool true
defaults write com.apple.controlcenter BatteryShowPercentage -bool true

###############################################################################
# Finder                                                                      #
###############################################################################

# Hide "Tags" section in sidebar
defaults write com.apple.finder ShowRecentTags -bool false

# Use column view by default (icnv=icon, Nlsv=list, clmv=column, glyv=gallery)
defaults write com.apple.finder FXPreferredViewStyle -string "clmv"

# Show all filename extensions
defaults write NSGlobalDomain AppleShowAllExtensions -bool true

# Show path bar
defaults write com.apple.finder ShowPathbar -bool true

# When performing a search, search the current folder by default
defaults write com.apple.finder FXDefaultSearchScope -string "SCcf"

# Disable the warning when changing a file extension
defaults write com.apple.finder FXEnableExtensionChangeWarning -bool false

# Keep folders on top when sorting by name
defaults write com.apple.finder _FXSortFoldersFirst -bool true

# New Finder windows show home directory
defaults write com.apple.finder NewWindowTarget -string "PfHm"
defaults write com.apple.finder NewWindowTargetPath -string "file://${HOME}/"

# Recents, Shared, Movies and Pictures in the sidebar can't be set with defaults
manual "Finder > Settings > Sidebar: uncheck Recents and Shared; check Movies and Pictures"

###############################################################################
# Trackpad                                                                    #
###############################################################################

# Enable tap to click
defaults write com.apple.AppleMultitouchTrackpad Clicking -bool true

# Enable secondary click (two-finger tap)
defaults write com.apple.AppleMultitouchTrackpad TrackpadRightClick -bool true

# Tracking speed (0 to 3, default is 1)
defaults write -g com.apple.trackpad.scaling -float 1.2

# Click pressure threshold (0 = light, 1 = medium, 2 = firm)
defaults write com.apple.AppleMultitouchTrackpad FirstClickThreshold -int 1
defaults write com.apple.AppleMultitouchTrackpad SecondClickThreshold -int 1

# Enable force click
defaults write -g com.apple.trackpad.forceClick -bool true

# Use trackpad for dragging with three finger drag
defaults write com.apple.AppleMultitouchTrackpad TrackpadThreeFingerDrag -bool true

# Move three-finger swipe gestures to four fingers so they don't conflict with dragging
defaults write com.apple.AppleMultitouchTrackpad TrackpadThreeFingerHorizSwipeGesture -int 0
defaults write com.apple.AppleMultitouchTrackpad TrackpadThreeFingerVertSwipeGesture -int 0
defaults write com.apple.AppleMultitouchTrackpad TrackpadFourFingerHorizSwipeGesture -int 2
defaults write com.apple.AppleMultitouchTrackpad TrackpadFourFingerVertSwipeGesture -int 2

###############################################################################
# Keyboard                                                                    #
###############################################################################

# Fast key repeat rate (lower = faster, default is 6)
defaults write -g KeyRepeat -int 2

# Short delay until key repeat (lower = shorter, default is 25)
defaults write -g InitialKeyRepeat -int 15

# Disable "Select the previous input source" shortcut (Ctrl+Space)
/usr/libexec/PlistBuddy -c "Set :AppleSymbolicHotKeys:60:enabled false" ~/Library/Preferences/com.apple.symbolichotkeys.plist 2>/dev/null ||
  /usr/libexec/PlistBuddy -c "Add :AppleSymbolicHotKeys:60:enabled bool false" ~/Library/Preferences/com.apple.symbolichotkeys.plist

###############################################################################
# Hammerspoon                                                                 #
###############################################################################

# Use XDG config directory
defaults write org.hammerspoon.Hammerspoon MJConfigFile "~/.config/hammerspoon/init.lua"

# Hide menu bar icon
defaults write org.hammerspoon.Hammerspoon MJShowMenuIconKey -bool false

###############################################################################
# PAM (Touch ID for sudo in tmux/screen)                                      #
###############################################################################

# Use sudo_local which survives macOS updates
PAM_LOCAL="/etc/pam.d/sudo_local"
PAM_LINE="auth       optional       /opt/homebrew/lib/pam/pam_reattach.so"

if [ ! -f "$PAM_LOCAL" ] || ! grep -q "pam_reattach.so" "$PAM_LOCAL"; then
  echo "$PAM_LINE" | sudo tee "$PAM_LOCAL" >/dev/null
fi

###############################################################################
# Power Management                                                            #
###############################################################################

# Turn display off after 120 minutes on battery
sudo pmset -b displaysleep 120

# Never turn display off on power adapter
sudo pmset -c displaysleep 0

# Never start the screen saver (0 = disabled)
defaults -currentHost write com.apple.screensaver idleTime -int 0

# Require password immediately after sleep (no defaults key works for this anymore)
manual "System Settings > Lock Screen: set \"Require password after screen saver begins or display is turned off\" to Immediately"

###############################################################################
# Apply changes                                                               #
###############################################################################

# Restart affected applications
for app in Dock Finder SystemUIServer ControlCenter Spotlight; do
  killall "$app" 2>/dev/null
done

if killall Hammerspoon 2>/dev/null; then
  open -a Hammerspoon
else
  manual "Start Hammerspoon (open -a Hammerspoon) and grant it Accessibility access"
fi

manual "Click the menu bar clock > Edit Widgets, and add the Calendar widget (Month or Up Next)"

###############################################################################
# Summary                                                                     #
###############################################################################

if ((${#MANUAL_STEPS[@]})); then
  printf '\n%sManual steps%s\n' "$YELLOW$BOLD" "$RESET"
  for i in "${!MANUAL_STEPS[@]}"; do
    printf '  %s%d.%s %s\n' "$YELLOW" "$((i + 1))" "$RESET" "${MANUAL_STEPS[$i]}"
  done
fi

printf '\n%sSome changes may require logout/restart to take effect.%s\n' "$DIM" "$RESET"
printf '%s✓ Done%s\n' "$GREEN$BOLD" "$RESET"
