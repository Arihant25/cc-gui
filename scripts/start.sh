#!/bin/bash
# Starts the cc-gui server in a tmux session named cc-gui and prints the link with the token.
# It works from plain Termux and from inside the Debian proot.
set -e
DIR="$(cd "$(dirname "$0")/.." && pwd)"
TERMUX_BIN=/data/data/com.termux/files/usr/bin

# Keep the CPU awake so Android does not pause the server.
if command -v termux-wake-lock >/dev/null 2>&1; then
  termux-wake-lock || true
elif [ -x "$TERMUX_BIN/termux-wake-lock" ]; then
  "$TERMUX_BIN/termux-wake-lock" || true
fi

if [ -n "$PREFIX" ] && [ -d "$PREFIX/var/lib/proot-distro" ] && [ ! -f /etc/debian_version ]; then
  # Plain Termux. The tmux server here keeps running after the Termux window closes.
  command -v tmux >/dev/null 2>&1 || pkg install -y tmux
  if tmux has-session -t cc-gui 2>/dev/null; then
    echo "cc-gui is already running. Restart it with: tmux kill-session -t cc-gui, then run this script again."
  else
    # This script lives inside Debian's files. Turn its Termux path into the path Debian sees.
    ROOTFS="$PREFIX/var/lib/proot-distro/installed-rootfs/debian"
    case "$DIR" in
      "$ROOTFS"/*) INNER="${DIR#"$ROOTFS"}" ;;
      *) INNER=/root/cc-gui ;;
    esac
    tmux new-session -d -s cc-gui "proot-distro login debian --shared-tmp -- bash -lc 'cd \"$INNER\" && { [ -d web/dist ] || npm run build; } && IS_SANDBOX=1 node server/index.js'"
  fi
  TOKEN_FILE="$PREFIX/var/lib/proot-distro/installed-rootfs/debian/root/.config/cc-gui/token"
else
  # Inside Debian. This tmux lives as long as the Termux session that runs proot.
  command -v tmux >/dev/null 2>&1 || { echo "tmux is missing. Install it with: apt install tmux"; exit 1; }
  [ -d "$DIR/web/dist" ] || (cd "$DIR" && npm run build)
  if tmux has-session -t cc-gui 2>/dev/null; then
    echo "cc-gui is already running. Restart it with: tmux kill-session -t cc-gui, then run this script again."
  else
    tmux new-session -d -s cc-gui "cd '$DIR' && IS_SANDBOX=1 node server/index.js"
  fi
  TOKEN_FILE="$HOME/.config/cc-gui/token"
fi

PORT=8787
CONF="$(dirname "$TOKEN_FILE")/config.json"
if [ -f "$CONF" ]; then
  P=$(grep -o '"port": *[0-9]*' "$CONF" | grep -o '[0-9]*$' || true)
  [ -n "$P" ] && PORT=$P
fi
# Wait until the server answers, not only until a token exists: the token file survives restarts.
UP=0
for _ in $(seq 1 240); do
  if curl -s -m 1 "http://127.0.0.1:$PORT/api/ping" 2>/dev/null | grep -q ok; then UP=1; break; fi
  sleep 0.5
done
if [ "$UP" != 1 ]; then
  echo "The server did not start. Check its output with: tmux attach -t cc-gui"
  exit 1
fi
if [ -s "$TOKEN_FILE" ]; then
  echo "Open this link in Chrome:"
  echo "http://127.0.0.1:$PORT/#t=$(cat "$TOKEN_FILE")"
else
  echo "The server did not write its token. Check its output with: tmux attach -t cc-gui"
  exit 1
fi
