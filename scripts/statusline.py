#!/usr/bin/env python3
# Claude Code status line. Saves the JSON it gets to ~/.cache/cc-gui/statusline.json for the cc-gui server,
# then prints a short line with the model, the 5-hour and 7-day limits and the time left until each resets.
import json, os, sys, time
raw = sys.stdin.read()
path = os.path.expanduser('~/.cache/cc-gui/statusline.json')
try:
    data = json.loads(raw)
except Exception:
    data = {}
try:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + '.tmp'
    with open(tmp, 'w') as f:
        json.dump({'savedAt': int(time.time() * 1000), 'data': data}, f)
    os.replace(tmp, path)
except Exception:
    pass
def left(resets_at):
    if not isinstance(resets_at, (int, float)):
        return ''
    s = int(resets_at - time.time())
    if s <= 0:
        return ' (now)'
    d, s = divmod(s, 86400)
    h, s = divmod(s, 3600)
    m = s // 60
    if d:
        return f' ({d}d{h}h)'
    if h:
        return f' ({h}h{m}m)'
    return f' ({m}m)'

# Only the first word of the model name, so the line fits a phone screen.
parts = [(((data.get('model') or {}).get('display_name')) or 'Claude').split()[0]]
rl = data.get('rate_limits') or {}
for key, label in (('five_hour', '5h'), ('seven_day', '7d')):
    v = rl.get(key) or {}
    pct = v.get('used_percentage', v.get('utilization'))
    if isinstance(pct, (int, float)):
        parts.append(f'{label} {round(pct)}%{left(v.get("resets_at"))}')
print(' · '.join(parts))
