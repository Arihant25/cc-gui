---
name: cc-gui
description: Set up, start, update or fix cc-gui, the Android app for Claude Code that runs in Termux on the same phone. Use when the user asks to install cc-gui, start or restart its server, get the app link, connect adb for the live screen, update cc-gui, or when the cc-gui app says it can't reach or was refused by the server.
---

# cc-gui

cc-gui is a web app installed from Chrome on an Android phone. It talks to a Node server at `http://127.0.0.1:8787` (or the port in `~/.config/cc-gui/config.json`) that runs Claude Code through the Agent SDK. You are most likely running inside the Debian proot in Termux on that phone. Paths below are as Debian sees them. Plain Termux sees Debian's root folder at `$PREFIX/var/lib/proot-distro/containers/debian/rootfs/root` with proot-distro 4, or `$PREFIX/var/lib/proot-distro/installed-rootfs/debian/root` with older versions.

## Check the state first

Run these and read the results before changing anything:

```sh
ls ~/cc-gui/package.json ~/cc-gui/web/dist/index.html   # installed and built?
curl -s -m 2 http://127.0.0.1:8787/api/ping             # {"ok":true} means the server is up
tmux ls 2>/dev/null                                     # a cc-gui session inside Debian?
ls ~/.local/bin/claude && ~/.local/bin/claude --version # Claude Code installed?
adb devices                                             # a 127.0.0.1:<port> device for the live screen?
```

## Set it up

If `~/cc-gui` is missing, the fastest path is the install script, which the user runs in plain Termux, not inside Debian (it installs Debian itself):

```sh
curl -fsSL https://raw.githubusercontent.com/Arihant25/cc-gui/main/scripts/install.sh | bash
```

If Debian and Claude Code already exist (you are running in it), do the cc-gui part yourself:

```sh
export npm_config_cache=$HOME/.cache/npm
git clone --depth 1 https://github.com/Arihant25/cc-gui ~/cc-gui
cd ~/cc-gui && (npm install || npm install --maxsockets=1) && npm run build
mkdir -p ~/projects
./scripts/setup-statusline.sh
```

`npm install` removes the Agent SDK's bundled copies of Claude Code when `~/.local/bin/claude` exists, which saves about 770 MB.

## Start, restart, get the link

- Start: `~/cc-gui/scripts/start.sh`. It waits until the server answers, then prints `http://127.0.0.1:<port>/#t=<token>`. Started from inside Debian, the server lives as long as this Termux session. Started from plain Termux, it keeps running after Termux closes, so tell the user to prefer that after setup.
- Restart: tap Restart server in the app's Settings, or send the `restart` RPC. The server exits with 75 once no turn is running and the loop in `start.sh` starts it again. Do not kill the node process: when it was started from plain Termux it is the main process of its proot, which then kills everything inside it. Without the loop (a server started before this change), stop it with `tmux kill-session -t cc-gui` or by closing it from Termux, then start again. Never restart it while a turn is running in the app: the server runs those turns, and killing it ends them. If this conversation itself is running inside cc-gui, do not restart the server at all; ask the user to do it.
- The link holds the token. Give it to the user to open in Chrome, but do not paste it anywhere else, commit it or put it in a log. The token is in `~/.config/cc-gui/token`. Deleting that file and restarting makes a new one.
- One-tap start after a reboot: the Termux:Widget task `~/.shortcuts/tasks/cc-gui` in Termux's home (copied from `scripts/termux-widget-cc-gui`). It runs without a window and logs to `~/.cache/cc-gui/widget.log` in Termux's home. Without tmux in Termux, `start.sh` runs the server with nohup and logs to `~/.cache/cc-gui/server.log` there; stop it with `pkill -f server/index.js` inside Debian. With Termux:Boot installed, `scripts/termux-boot-cc-gui` goes in `~/.termux/boot/`.

## Update

```sh
cd ~/cc-gui && git pull --ff-only && npm install && npm run build
```

Then restart the server as above. A front-end-only change needs only `npm run build` and a reload of the app.

## Live screen (adb)

The phone must have Wireless debugging on (Settings, System, Developer options), which needs Wi-Fi. Pairing is a one-time step the user does in split screen: `adb pair 127.0.0.1:<pairing port> <code>`. Then `adb connect 127.0.0.1:<port>` with the port under "IP address and port". After that, `adb -s 127.0.0.1:<port> tcpip 5555` and `adb connect 127.0.0.1:5555` give a port that stays the same until the phone reboots. Always pass `-s <serial>`, because an emulator may also be listed.

## When something is wrong

| The app says | Do this |
| --- | --- |
| It can't reach the server | Check `/api/ping`. If it fails, start the server. Read errors with `tmux attach -t cc-gui` (Ctrl+B, then D, to leave). |
| The server refused it | The app has an old token, or was opened through `localhost`. Give the user the link from `start.sh`. |
| The server runs in fallback mode | The Agent SDK did not load. Run `npm install` in `~/cc-gui` and restart. |
| adb is not connected | Wireless debugging is off or its port changed. Reconnect as above. |
| No usage limits | Run `scripts/setup-statusline.sh`, then send one prompt in Claude Code in Termux. |
| Port 8787 is taken | Put `{"port": 8788}` in `~/.config/cc-gui/config.json` and restart. |

Before you finish, check that `/api/ping` answers and tell the user what you changed and anything they still have to do on the phone, such as opening the link or installing the app from Chrome's menu.
