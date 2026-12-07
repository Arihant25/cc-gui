# cc-gui

A phone app for [Claude Code](https://code.claude.com) on Android. It is a web app that you install from Chrome. It talks to a small Node server that runs in Termux on the same phone and drives Claude Code through the Claude Agent SDK.

cc-gui is an independent project. It is not made or endorsed by Anthropic.

## What it does

- Pick a project folder and chat with Claude Code. Replies stream in as Markdown with code blocks you can copy.
- Each tool call is one line, such as `Read src/app.ts` or `Ran npm test · exit 0`. Tap it to see the input and output.
- Approve or deny edits and commands from a bottom sheet that shows the diff or the exact command. A denial can carry a note back to Claude.
- Switch the permission mode (Skip approvals, Ask, Accept edits, Plan) and the model for the next prompt.
- Resume any session from `~/.claude/projects/`, including sessions started in the terminal.
- See tokens, cost and duration after each turn, and a running total per session.
- Reconnect after the phone sleeps and get every event you missed.

Planned next are a file browser, image attachments, voice input, notifications, snippets, a share target and a live view of the phone screen with tap marks. See [PLAN.md](PLAN.md).

## How it works

```
Chrome (installed web app)  <--WebSocket, token-->  Node server in Termux  -->  Claude Agent SDK  -->  Claude Code
        127.0.0.1:8787                               server/index.js            server/runner.js
```

The server binds to 127.0.0.1 only and hosts the built app from `web/dist`. Every event has a rising sequence number, and the server keeps the last 2,000 so the app can replay what it missed. Session history comes from Claude Code's own files, so there is no database.

## Requirements

- Android with [Termux](https://github.com/termux/termux-app) and a Debian proot from `proot-distro`
- Node 20 or newer inside Debian
- Claude Code installed in Debian, with you signed in

## Install

```sh
proot-distro login debian
apt install -y tmux git nodejs npm
git clone https://github.com/Arihant25/cc-gui ~/cc-gui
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

## Security

The app starts in the Skip approvals mode, where Claude edits files and runs commands without asking. Tap the mode label next to the prompt to switch to Ask, Accept edits or Plan.

The server listens on 127.0.0.1 only. Sockets must carry the token from `~/.config/cc-gui/token` and come from the origin `http://127.0.0.1:8787`. The token and prompts are never written to log files. Raw HTML in replies is shown as text, and the page has a strict content security policy.

To report a security problem, open a private advisory on the repository's Security tab.

## Contributing

Issues and pull requests are welcome. The design rules are in [DESIGN.md](DESIGN.md) and the writing rules are in [PLAN.md](PLAN.md). Please follow both. Run `npm run build` before you open a pull request and keep the gzipped JavaScript under 150 kB.

## License

[MIT](LICENSE)
