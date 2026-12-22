export XDG_BIN_HOME="${HOME}/.local/bin"
export XDG_CACHE_HOME="${HOME}/.cache"
export XDG_CONFIG_HOME="${HOME}/.config"
export XDG_DATA_HOME="${HOME}/.local/share"
export XDG_STATE_HOME="${HOME}/.local/state"

export ZDOTDIR="${XDG_CONFIG_HOME}/zsh"
export CLAUDE_CONFIG_DIR="${XDG_CONFIG_HOME}/claude"
export PI_CODING_AGENT_DIR="${XDG_CONFIG_HOME}/pi/agent"
export PI_CODING_AGENT_SESSION_DIR="${XDG_STATE_HOME}/pi/agent/sessions"

# Stop macOS from saving per-terminal zsh sessions (Terminal.app feature)
export SHELL_SESSIONS_DISABLE=1
