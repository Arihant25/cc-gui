# cc-gui

A phone app for [Claude Code](https://code.claude.com) on Android. It is a web app that you install from Chrome. It talks to a small Node server that runs in Termux on the same phone and drives Claude Code through the Claude Agent SDK.

The whole project was built from start to finish on a Pixel 6a, with Claude Code running in Termux on the phone. No computer was used.

Website: https://arihant25.github.io/cc-gui/

Demo video: [cc-gui adds its own icons](https://arihant25.github.io/cc-gui/demo.mp4) (1:14). From the phone, Claude gives every button in the app it is running in an icon, rebuilds the app and reloads it.

cc-gui is an independent project. It is not made or endorsed by Anthropic.

## What it does

- Pick a project folder and chat with Claude Code. Replies stream in as Markdown with code blocks you can copy.
- Each tool call is one line, such as `Read src/app.ts` or `Ran npm test · exit 0`. Tap it to see the input and output.
- Approve or deny edits and commands from a sheet that shows the diff or the exact command. A denial can carry a note back to Claude.
- Switch the permission mode (Skip approvals, Ask, Accept edits, Plan) and the model for the next prompt.
- Resume any session from `~/.claude/projects/`, including sessions started in the terminal.
- See tokens, cost and duration after each turn, and your 5-hour and 7-day usage limits with the time until each resets.
- Browse project files, attach photos, dictate prompts and keep snippets as chips above the keyboard.
- Share a link or text from any app into a new prompt.
- Sign in to more than one Claude account and switch between them in Settings.
- Type while Claude works. The message goes into the running turn, and Claude reads it after its current tool call.
- Get a notification when Claude finishes or needs your approval.
- Watch the phone screen live while Claude controls the phone through adb, with a mark for every tap, swipe and typed text.

## Set it up on your phone

The same steps with a screenshot for each one are at https://arihant25.github.io/cc-gui/setup.html.

### Quick install

Install Termux from GitHub (step 1) and set its battery use to Unrestricted (step 2). Then run this in Termux:

```sh
curl -fsSL https://raw.githubusercontent.com/Arihant25/cc-gui/main/scripts/install.sh | bash
```

It does steps 3 to 8 for you and adds the home screen shortcut from "Start it again later". It skips whatever is already done, so you can run it again to update. When it finishes, sign in to Claude and install the app from Chrome as it tells you. The steps below do the same by hand.

The whole setup runs on the phone. It takes about 20 minutes, most of it downloads. You need Android 8 or newer, about 2 GB of free space and a Claude account that can use Claude Code.

### Step 1. Install Termux

1. Open https://github.com/termux/termux-app/releases in Chrome on the phone.
2. Under the latest release, download the APK that ends in `arm64-v8a.apk`. Most phones from the last few years use this one.
3. Open the downloaded file and install it. Allow Chrome to install apps when Android asks.

Do not use the Play Store version of Termux. It is old and its packages no longer install.

If you want the optional extras in steps 11 and 12, install Termux:Boot and Termux:API from the same place you got Termux. Apps from different sources cannot work together.

### Step 2. Let Termux run in the background

1. Open Android Settings, then Apps, then Termux.
2. Tap Battery and choose Unrestricted.

Android stops background apps without this, and the server would stop with them.

### Step 3. Install Debian inside Termux

Open Termux and run these commands one at a time. Answer `y` if a command asks you to confirm.

```sh
pkg update && pkg upgrade -y
pkg install -y proot-distro tmux
proot-distro install debian
```

### Step 4. Install the tools in Debian

```sh
proot-distro login debian
apt update && apt install -y nodejs npm git tmux adb curl python3
node --version
```

The last command must print v20 or higher.

### Step 5. Install Claude Code and sign in

Still inside Debian, run:

```sh
curl -fsSL https://claude.ai/install.sh | bash
echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.bashrc
source ~/.bashrc
claude
```

Claude Code opens and asks you to sign in. Follow the link it shows, sign in, and paste the code back. When you see the prompt, type `/exit`.

### Step 6. Download and build cc-gui

```sh
git clone https://github.com/Arihant25/cc-gui ~/cc-gui
cd ~/cc-gui
npm install
npm run build
mkdir -p ~/projects
```

If `npm install` stops with an ENOENT error, run `npm install --maxsockets=1` instead. Inside proot, npm sometimes fails when it downloads many files at once.

Your projects go in `~/projects`. Each folder there shows up in the app. You can also open any other folder by its path.

### Step 7. Show your usage limits (optional)

```sh
~/cc-gui/scripts/setup-statusline.sh
```

This makes Claude Code's status line save your 5-hour and 7-day limits for cc-gui, and it shows them in the terminal too, for example `Opus · 5h 28% (3h16m) · 7d 6% (5d18h)`. The limits appear in the app after the next time Claude Code shows its status line.

### Step 8. Start the server

Leave Debian, then copy the start command into Termux and run it from plain Termux, so the server keeps running after you close the Termux window. The same command is what the home screen widget runs later.

```sh
exit
mkdir -p ~/.shortcuts/tasks
proot-distro login debian -- cat /root/cc-gui/scripts/termux-widget-cc-gui > ~/.shortcuts/tasks/cc-gui
chmod 700 ~/.shortcuts/tasks/cc-gui
~/.shortcuts/tasks/cc-gui
```

It prints a link that looks like `http://127.0.0.1:8787/#t=6f3a...`. Long-press the link in Termux and copy it.

### Step 9. Open the app and install it

1. Paste the link into Chrome and open it. The app saves the token and removes it from the address bar.
2. Open the Chrome menu (the three dots) and tap Add to Home screen, then Install.
3. Open cc-gui from your home screen. Pick a project and send a prompt.

The first time you send a prompt, Chrome asks whether cc-gui may show notifications. Allow it to get a notification when Claude finishes.

The app starts in the Skip approvals mode, where Claude edits files and runs commands without asking. Tap the mode label above the prompt to switch to Ask, Accept edits or Plan.

### Step 10. Watch the phone screen (optional)

This lets Claude control the phone through adb and lets you watch it in the app.

1. Open Android Settings, then About phone, and tap Build number seven times to turn on Developer options.
2. Open Settings, then System, then Developer options, and turn on Wireless debugging. Your phone must be on Wi-Fi.
3. Put Termux and Settings side by side in split screen, because the pairing code disappears when you leave Settings.
4. In Wireless debugging, tap Pair device with pairing code. Note the port after `127.0.0.1:` and the six-digit code.
5. In Termux, log in to Debian and pair:

   ```sh
   proot-distro login debian
   adb pair 127.0.0.1:<pairing port> <code>
   ```

6. Back on the Wireless debugging screen, note the port under IP address and port (it is different from the pairing port), then connect:

   ```sh
   adb connect 127.0.0.1:<port>
   adb devices
   ```

`adb devices` should list `127.0.0.1:<port>  device`. In the app, open a chat and tap Screen. The connect port changes when Wireless debugging restarts, so run `adb connect` again when the app says adb is not connected.

### Step 11. Start the server when the phone restarts (optional)

Install the Termux:Boot app (see step 1), open it once, then run this in plain Termux:

```sh
mkdir -p ~/.termux/boot
proot-distro login debian -- cat /root/cc-gui/scripts/termux-boot-cc-gui > ~/.termux/boot/cc-gui
chmod 700 ~/.termux/boot/cc-gui
```

### Step 12. Notifications when the app is closed (optional)

The app shows its own notifications while it is open in the background. When Chrome has closed it, the server posts the notification instead, through Termux:API if it is installed, or through adb if step 10 is done. To use Termux:API, install the Termux:API app (see step 1), then run `pkg install -y termux-api` in plain Termux.

## Start it again later

After the phone restarts, or after you stop the server, cc-gui needs its server running again.

- **One tap:** install [Termux:Widget](https://github.com/termux/termux-widget/releases) from the same place you got Termux, add its widget to your home screen and tap **cc-gui**. It starts the server if needed and opens the app. The install script adds this shortcut. To add it by hand, run this in plain Termux:

  ```sh
  mkdir -p ~/.shortcuts/tasks
  proot-distro login debian -- cat /root/cc-gui/scripts/termux-widget-cc-gui > ~/.shortcuts/tasks/cc-gui
  chmod 700 ~/.shortcuts/tasks/cc-gui
  ```

- **From Termux:** run `~/.shortcuts/tasks/cc-gui`, or the start script from step 8.
- **Automatically:** set up Termux:Boot as in step 11.

The live screen needs adb again after a reboot. Turn on Wireless debugging and run `adb connect` as in step 10.

## Let Claude Code do it

The repository has a Claude Code skill that knows how to set up, start, update and fix cc-gui. Copy it into your skills folder inside Debian:

```sh
mkdir -p ~/.claude/skills && cp -r ~/cc-gui/skills/cc-gui ~/.claude/skills/
```

Then ask Claude Code something like "start cc-gui" or "cc-gui can't reach its server".

## Update

Run the quick install command again in plain Termux, or do it by hand inside Debian:

```sh
cd ~/cc-gui
git pull
npm install
npm run build
```

Then tap Restart server in the app's Settings. It waits for a running turn to end. If the app can't reach the server, start it as in step 8.

## Troubleshooting

The app says it can't reach the server. Start the server again as in step 8, then tap Retry.

The app says the server refused it. Open the link that `start.sh` prints. The token is in `~/.config/cc-gui/token` inside Debian. Delete that file and restart the server to make a new token.

The server does not start. In plain Termux, read `~/.cache/cc-gui/widget.log` and `~/.cache/cc-gui/server.log`. If tmux is installed in Termux, the server runs there instead, so read its output with `tmux attach -t cc-gui` and press Ctrl+B, then D, to leave it running.

Port 8787 is taken. Put `{"port": 8788}` in `~/.config/cc-gui/config.json` inside Debian, then restart the server.

The server prints that it runs in fallback mode. The Agent SDK did not load, so turns go through `claude -p` and approvals in the app are off. Run `npm install` again in `~/cc-gui`.

The usage limits do not show. Run step 7, then open Claude Code in Termux and send one prompt.

The screen view says adb is not connected. Turn on Wireless debugging and run `adb connect 127.0.0.1:<port>` in Debian with the current port.

## How it works

Everything runs on the phone. Chrome shows the app, and a Node server in Debian inside Termux runs Claude Code for it. Nothing listens on the network: the server binds to 127.0.0.1 only.

```mermaid
flowchart LR
  subgraph phone["Android phone"]
    direction LR

    subgraph chrome["Chrome · installed web app"]
      ui["Preact app<br/>web/src<br/>Projects · Chat · Sessions · Files · Settings"]
      sw["Service worker<br/>web/public/sw.js<br/>offline app shell"]
    end

    subgraph termux["Termux"]
      widget["Termux:Widget task<br/>Termux:Boot"]
      start["scripts/start.sh<br/>restart loop"]

      subgraph debian["Debian in proot"]
        server["server/index.js<br/>HTTP + WebSocket on 127.0.0.1:8787<br/>event log · RPC · approvals"]
        runner["runner.js<br/>one turn at a time per chat"]
        sdk["Claude Agent SDK"]
        cc["Claude Code<br/>~/.local/bin/claude"]
        sessions["sessions.js<br/>history from<br/>~/.claude/projects/*.jsonl"]
        files["files.js<br/>project files · image uploads"]
        limits["limits.js<br/>5h and 7d limits"]
        statusline["scripts/statusline.py<br/>saves Claude Code's status line JSON"]
        system["system.js<br/>CPU and RAM"]
        adbjs["adb.js<br/>screenshots · taps · swipes"]
        config[("~/.config/cc-gui<br/>token · config · costs")]
      end
    end

    adbd["Android adbd<br/>Wireless debugging<br/>127.0.0.1:5555"]
    notify["Android notifications<br/>Termux:API or adb"]
  end

  api[("Anthropic API")]

  widget --> start --> server
  ui <-- "WebSocket with token<br/>events, RPC, approvals" --> server
  server -- "built app from web/dist" --> sw
  server --> runner --> sdk --> cc
  cc -- "HTTPS" --> api
  cc -- "writes" --> sessions
  cc -- "runs" --> statusline --> limits
  server --> sessions
  server --> files
  server --> limits
  server --> system
  server --> adbjs <--> adbd
  server --> notify
  server --- config
```

A prompt, from the tap on Send to the reply on screen:

```mermaid
sequenceDiagram
  autonumber
  actor you as You
  participant app as App in Chrome
  participant srv as Server
  participant sdk as Agent SDK and Claude Code
  participant api as Anthropic API

  you->>app: Type a prompt, tap Send
  app->>srv: prompt over the WebSocket
  srv->>sdk: start a turn in the project folder
  loop until the turn ends
    sdk->>api: model request
    api-->>sdk: streamed reply and tool calls
    sdk-->>srv: messages
    srv-->>app: numbered events: text, tool rows, diffs
    opt the mode asks before a tool runs
      srv-->>app: approval request
      app-->>srv: Allow or Deny
    end
  end
  sdk-->>srv: result with cost and tokens
  srv-->>app: turn end
  app->>app: send the next queued prompt, if any
  srv-->>you: notification, if the app is closed
```

A few details:

- Every event has a rising sequence number, and the server keeps the last 2,000 of them. After the phone sleeps, the app asks for what it missed and replays it, so a turn keeps going when the screen is off.
- There is no database. Session history comes from Claude Code's own files in `~/.claude/projects`, and settings live in `~/.config/cc-gui`.
- The live screen uses `adb exec-out screencap` about twice a second and skips frames that have not changed. Taps and swipes go back through `adb shell input`.
- The usage limits come from the JSON Claude Code gives its status line, which `scripts/statusline.py` saves, and from rate limit events during turns.
- To restart, the server exits with code 75 and the loop in `scripts/start.sh` starts it again with the code on disk. Restart server in Settings does this, and waits for a running turn to end first.

## Security

The server listens on 127.0.0.1 only. Sockets must carry the token from `~/.config/cc-gui/token` and come from the app's own origin, `http://127.0.0.1` with the configured port (8787 unless you changed it). Open the app through `127.0.0.1`, not `localhost`, or the server refuses it. The token and prompts are never written to logs. Raw HTML in replies is shown as text, and the page has a strict content security policy. Uploaded images stay in `.cc-gui/uploads/` in the project, with a `.gitignore` that keeps them out of git.

To report a security problem, open a private advisory on the repository's Security tab.

## Contributing

Issues and pull requests are welcome. The design rules are in [DESIGN.md](DESIGN.md) and the writing rules are in [PLAN.md](PLAN.md). Please follow both. Run `npm run build` before you open a pull request and keep the gzipped JavaScript under 150 kB.

## License

[MIT](LICENSE)
