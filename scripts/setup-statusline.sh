#!/bin/bash
# Makes scripts/statusline.py the Claude Code status line, so cc-gui can show the 5-hour and 7-day limits.
# Your other settings in ~/.claude/settings.json are kept, and a backup is saved next to it.
set -e
DIR="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$HOME/.local/bin" "$HOME/.claude"
chmod +x "$DIR/scripts/statusline.py"
ln -sf "$DIR/scripts/statusline.py" "$HOME/.local/bin/cc-gui-statusline"
SETTINGS="$HOME/.claude/settings.json"
[ -f "$SETTINGS" ] && cp "$SETTINGS" "$SETTINGS.bak"
python3 - "$SETTINGS" <<'PY'
import json, os, sys
path = sys.argv[1]
try:
    with open(path) as f:
        settings = json.load(f)
except FileNotFoundError:
    settings = {}
settings['statusLine'] = {'type': 'command', 'command': '~/.local/bin/cc-gui-statusline', 'padding': 0}
with open(path, 'w') as f:
    json.dump(settings, f, indent=2)
print('The status line is set. Open Claude Code once and send a prompt so the limits show up in cc-gui.')
PY
