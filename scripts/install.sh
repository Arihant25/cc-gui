#!/data/data/com.termux/files/usr/bin/bash
# One-command setup for cc-gui. Run it in plain Termux (not inside Debian):
#
#   curl -fsSL https://raw.githubusercontent.com/Arihant25/cc-gui/main/scripts/install.sh | bash
#
# It installs Debian in Termux, then Node, git, tmux, adb and Claude Code inside Debian, builds
# cc-gui, adds a home screen shortcut and starts the server. Steps that are already done are
# skipped, so it is safe to run again, for example to update.
set -euo pipefail

say () { printf '\n\033[1m%s\033[0m\n' "$*"; }
fail () { printf '\n\033[31m%s\033[0m\n' "$*" >&2; exit 1; }

[ -n "${PREFIX:-}" ] && [ -d "$PREFIX/bin" ] || fail "Run this in Termux on Android."
[ -f /etc/debian_version ] && fail "You are inside Debian. Type exit to go back to plain Termux, then run this again."

# proot-distro 4 keeps Debian in containers/debian/rootfs, older versions in installed-rootfs/debian.
rootfs () {
  local d="$PREFIX/var/lib/proot-distro"
  if [ -d "$d/containers/debian/rootfs/etc" ]; then echo "$d/containers/debian/rootfs"; else echo "$d/installed-rootfs/debian"; fi
}
ROOTFS="$(rootfs)"
REPO="${CC_GUI_REPO:-https://github.com/Arihant25/cc-gui}"
in_debian () { proot-distro login debian --shared-tmp -- bash -lc "$1"; }

say "1/6  Termux packages"
pkg update -y >/dev/null 2>&1 || true
pkg install -y proot-distro tmux curl >/dev/null

say "2/6  Debian (a few minutes the first time)"
if [ -d "$ROOTFS/etc" ]; then echo "Debian is already installed."; else proot-distro install debian; fi
ROOTFS="$(rootfs)"

say "3/6  Node, git, tmux, adb and Python inside Debian"
in_debian 'export DEBIAN_FRONTEND=noninteractive
apt-get update -qq && apt-get install -y -qq nodejs npm git tmux adb curl python3 >/dev/null
v=$(node --version | tr -dc 0-9. | cut -d. -f1)
[ "$v" -ge 20 ] || { echo "Node $(node --version) is too old. cc-gui needs Node 20 or newer."; exit 1; }
echo "Node $(node --version)"'

say "4/6  Claude Code"
in_debian 'grep -q "\.local/bin" ~/.bashrc 2>/dev/null || echo '"'"'export PATH="$HOME/.local/bin:$PATH"'"'"' >> ~/.bashrc
if [ -x ~/.local/bin/claude ]; then echo "Claude Code is already installed: $(~/.local/bin/claude --version)"
else curl -fsSL https://claude.ai/install.sh | bash; fi'

say "5/6  cc-gui"
in_debian "export npm_config_cache=\$HOME/.cache/npm
if [ -d ~/cc-gui/.git ]; then cd ~/cc-gui && git pull --ff-only; else git clone --depth 1 '$REPO' ~/cc-gui && cd ~/cc-gui; fi
npm install --no-fund --no-audit || npm install --no-fund --no-audit --maxsockets=1
npm run build
mkdir -p ~/projects
./scripts/setup-statusline.sh"

say "6/6  Shortcut and start"
# A task, so the widget starts cc-gui in the background without opening a Termux window.
mkdir -p "$HOME/.shortcuts/tasks"
install -m 700 "$ROOTFS/root/cc-gui/scripts/termux-widget-cc-gui" "$HOME/.shortcuts/tasks/cc-gui"
rm -f "$HOME/.shortcuts/cc-gui"
if [ -d "$HOME/.termux/boot" ]; then
  install -m 700 "$ROOTFS/root/cc-gui/scripts/termux-boot-cc-gui" "$HOME/.termux/boot/cc-gui"
  echo "Termux:Boot found. cc-gui will start when the phone starts."
fi
# Restart the server so an update takes effect.
tmux kill-session -t cc-gui 2>/dev/null || true
bash "$ROOTFS/root/cc-gui/scripts/start.sh"

cat <<'EOF'

Done. What is left:

  1. Sign in to Claude, once:
       proot-distro login debian
       claude
     Follow the link, sign in, paste the code, then type /exit and exit.

  2. Open the link above in Chrome. In Chrome's menu, tap
     Install and create shortcut, then Install.

  3. To start cc-gui after a restart, add the Termux:Widget widget to your
     home screen and tap cc-gui. Or run this in Termux:
       ~/.shortcuts/tasks/cc-gui

Guide and troubleshooting: https://arihant25.github.io/cc-gui/setup.html
EOF
