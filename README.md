# cc-gui

cc-gui is a phone app for Claude Code. A Node server runs in Termux on 127.0.0.1:8787 and the app is installed from Chrome.

## Install

These steps assume Termux with a Debian proot where Claude Code works and you are signed in.

```sh
proot-distro login debian
apt install -y tmux git nodejs npm
git clone https://github.com/<you>/cc-gui ~/cc-gui
cd ~/cc-gui
npm install
npm run build
```

If npm stops with ENOENT errors inside proot, run it again with one download at a time.

```sh
npm install --maxsockets=1
```

In Android settings, open Apps, then Termux, then Battery, and set it to Unrestricted. Android stops background apps otherwise.

## Start

Run this in plain Termux, outside Debian, so the server keeps running after you close the Termux window.

```sh
pkg install -y tmux
/data/data/com.termux/files/usr/var/lib/proot-distro/installed-rootfs/debian/root/cc-gui/scripts/start.sh
```

It also works inside Debian, but then the server stops when that Termux session closes.

```sh
~/cc-gui/scripts/start.sh
```

The script prints a link such as `http://127.0.0.1:8787/#t=...`. Open it in Chrome once. The app stores the token and removes it from the address bar.

To install the app, open the Chrome menu and tap Add to Home screen, then Install.

To start the server after the phone restarts, install the Termux:Boot app and copy the boot script.

```sh
mkdir -p ~/.termux/boot
cp /data/data/com.termux/files/usr/var/lib/proot-distro/installed-rootfs/debian/root/cc-gui/scripts/termux-boot-cc-gui ~/.termux/boot/cc-gui
```

## Update

```sh
cd ~/cc-gui
git pull
npm install
npm run build
tmux kill-session -t cc-gui
./scripts/start.sh
```

## Troubleshooting

The app says it can't reach the server. Start it again with `scripts/start.sh` and tap Retry.

The app says the server refused it. Open the link that `scripts/start.sh` prints. The token is in `~/.config/cc-gui/token` inside Debian. Delete that file and restart the server to make a new one.

The server does not start. Read its output.

```sh
tmux attach -t cc-gui
```

Press Ctrl+B, then D, to leave it running.

Port 8787 is taken. Set another port in `~/.config/cc-gui/config.json`, for example `{"port": 8788}`, then restart the server.

The server prints that it runs in fallback mode. The Agent SDK did not load, so turns go through `claude -p` and approvals in the app are off. Run `npm install` again to fix it.

The app starts in the Skip approvals mode. Tap the mode label next to the prompt to switch to Ask, Accept edits or Plan.
