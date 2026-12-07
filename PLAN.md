# Termux Claude Code GUI: build plan

7 Dec 2026

Copy everything below this line and paste it into Claude Code, opened in an empty folder in Termux. It is one prompt with every step in it.

## Task

Build cc-gui, an Android app for Claude Code. The app is a web app that I install to my home screen from Chrome. It talks to a small Node server that runs in Termux on this same phone and drives Claude Code. Claude Code already works in this Termux and I am signed in.

Work through all four phases under "Build order" without stopping to ask me, unless a step cannot be undone or you are blocked. Before you write code, save this whole prompt as PLAN.md in the project. Then write PRODUCT.md (what the app is for, in five lines) and DESIGN.md (the tokens and rules from the design section). Check your work against those files at the end of each phase. When a phase is done, run its checks, fix what fails, commit with git, and move on to the next phase.

## Architecture

A Node server in Termux runs Claude Code through the Claude Agent SDK and streams every event to the app over a WebSocket. The same server also hosts the app's files, so nothing else needs installing on the phone.

| Part | Choice | Why |
| --- | --- | --- |
| Bridge server | Node 20+, ws, plain http, @anthropic-ai/claude-agent-sdk | Claude Code already needs Node. The SDK's canUseTool callback lets the app approve or deny each edit and command. |
| Fallback runner | claude -p --output-format stream-json --verbose, resumed with --resume &lt;id&gt; | Use this only if the SDK fails to start under Termux. It loses in-app approvals. |
| App | Preact + Vite, built to web/dist, installed as a PWA from Chrome | Small bundle, and it installs without Android Studio. 127.0.0.1 counts as a secure origin, so the service worker and notifications work. |
| Markdown | marked + highlight.js core with about 12 languages registered | Keeps the bundle small compared with loading every grammar. |
| Diffs | diff package, rendered by our own component | No heavy editor component is needed. |
| History | Read Claude Code's own session files in ~/.claude/projects/ | No database, and sessions started in the terminal show up too. |
| Settings | ~/.config/cc-gui/config.json | Project roots, port, default model. |

### Folder layout

```
cc-gui/
  PLAN.md  DESIGN.md  PRODUCT.md
  server/   index.js  runner.js  sessions.js  auth.js
  web/      src/  public/manifest.webmanifest  public/sw.js
  scripts/  start.sh
```

### Message protocol

The app sends prompt (text, cwd, optional sessionId, optional attachment paths), interrupt, and permission (request id, allow or deny, optional note).

The server sends text_delta, tool_use, tool_result, permission_request, result (cost, tokens, duration, session id) and error. Every event carries a rising seq number so the app can ask for missed events after a reconnect.

## Build order

### Phase 1. Bridge and chat

1. Server listens on 127.0.0.1:8787 only. It serves web/dist and a WebSocket at /ws.
2. On first start, the server writes a random 32-byte token to ~/.config/cc-gui/token and prints http://127.0.0.1:8787/#t=&lt;token&gt;. The app reads the token from the URL once, stores it, and removes it from the address bar. The server rejects any socket without the token or with an Origin that is not http://127.0.0.1:8787.
3. scripts/start.sh runs termux-wake-lock, then starts the server inside a tmux session named cc-gui, so it survives closing Termux.
4. Project picker. It lists folders under the roots in config.json (default ~/projects), with a text field to type any other path. Long paths are shortened in the middle, never cut at the end.
5. Chat screen. Assistant text streams in as Markdown. Code blocks show the language name and a Copy button. Tool calls show as one-line rows, for example Read src/app.ts or Ran npm test · exit 0. Tapping a row opens its input and output.
6. While Claude works, the Send button becomes Stop, which sends interrupt. A status line above the input names the current step and the elapsed time, for example Running Bash · 0:42.
7. Reconnect. The server keeps the last 2,000 events across turns, capped at 24 MB. When the socket drops, the app reconnects with its last seq and replays what it missed.

Checks: send "list the files here" and see streamed text plus a tool row. Lock the phone for one minute during a long task, unlock it, and see the full output with nothing missing. Open the app without the token and get refused.

### Phase 2. Control and history

1. Approvals. When Claude wants to edit a file or run a command, a bottom sheet shows the diff or the exact command. The buttons are "Allow once", "Allow for this session" and "Deny". Deny has an optional note field that goes back to Claude.
2. Diff view. Unified diff with line numbers and added and removed lines marked by colour and by + and -, so the meaning does not rely on colour alone. Lines wrap. Nothing scrolls sideways.
3. Mode and model. A sheet changes the permission mode (Ask, Accept edits, Plan) and the model for the next prompt. The current mode always shows as a plain text label next to the input.
4. Sessions. A list built from ~/.claude/projects/, newest first. Each row shows the first prompt as its title, the project folder and the date. Tapping a row resumes that session. A search field filters by prompt text.
5. Cost. After each turn, one quiet line shows tokens in, tokens out, cost and duration. The session screen shows the running total.

Checks: ask Claude to change one line in a file, deny it with a note, and see Claude respond to the note. Allow the retry and see the diff. Resume a session that you started in the terminal.

### Phase 3. Phone features

1. Files. A read-only file tree for the current project with syntax highlighting. A long press on a file inserts @path/to/file into the prompt.
2. Attachments. Camera or gallery images are saved to &lt;project&gt;/.cc-gui/uploads/ and their paths are added to the prompt.
3. Voice. A mic button uses the Web Speech API to dictate into the input. If the browser does not support it, hide the button.
4. Notifications. When a turn ends or needs approval while the app is in the background, show a local notification through the service worker. Also call termux-notification from the server if termux-api is installed.
5. Snippets. Saved prompts and slash commands appear as a row of chips above the keyboard. They can be added, renamed and deleted in Settings.
6. Share target. Register the PWA as an Android share target, so text or a link shared from another app opens a new prompt with that text in it.

Checks: share a link from Chrome into the app. Start a long task, switch apps, and get a notification when it ends. Dictate a prompt.

### Phase 4. Live screen and tap highlights

I use Claude Code mainly to control this phone through adb, connected to itself over Wireless debugging at 127.0.0.1. This phase lets me watch what Claude sees and where it taps.

1. adb status. The server runs adb devices every 10 seconds and sends the result to the app. When no device is connected, the screen view shows "adb is not connected. Open Wireless debugging, then run adb connect 127.0.0.1:&lt;port&gt; in Termux." with a Retry button.
2. Live screen. A Screen button in the chat header opens the view as the top half of the screen, with the chat below. Tapping the image makes it full screen. While the view is open, the server captures adb exec-out screencap -p about twice a second, skips frames that have not changed, and sends them as binary WebSocket messages. Capture stops when the view is closed or the app goes to the background.
3. Frame rate. Show the actual frames per second as a small meta line under the image. If capture takes longer than 2 seconds, show "Screen capture is slow" instead of freezing silently.
4. Coordinates. Read the device size once with adb shell wm size, and map device pixels to the image's displayed size, including rotation.
5. Tap highlights. The server watches every tool call that acts on the screen. That covers adb MCP tools for tap, swipe, long press and typing, and Bash commands that contain adb shell input tap, swipe or text. For each one it sends a screen_action event with the kind, the coordinates and a timestamp.
6. Drawing. A tap is a ring in the accent colour at the tap point. A long press is a filled ring. A swipe is a line with an arrowhead from start to end. Typing shows the typed text in a small label near the focused point. Each mark fades out over 1 second. With reduced motion on, marks stay still for 2 seconds and then disappear.
7. Action list. Under the image, show the last 10 actions as plain rows, for example Tap 540, 1210 · 2s ago or Swipe up · 5s ago. Tapping a row redraws its mark on the current frame.

Checks: ask Claude to open Settings and scroll down while the screen view is open in split screen. Every tap and swipe shows a mark in the right place, in portrait and in landscape. Turn off Wireless debugging and see the adb message within 10 seconds.

## Design rules

The app is a work tool, so it should look calm and plain, like a good terminal or a text editor rather than a landing page. These rules come from the anti-patterns list at impeccable.style. Put them in DESIGN.md and follow them on every screen.

### Tokens

Define every value as a CSS variable and use nothing else.

- Colours. Neutral greys for surfaces and text, plus one accent (a muted blue such as #3b6fd8 in light mode). The accent appears once per screen, on the primary action. Status colours are used only for status: green for success, amber for waiting, red for errors. Support light and dark themes, following the system setting.
- Contrast. At least 4.5:1 for text and 3:1 for controls and borders, in both themes. Never put text on a gradient.
- Type. The system font (Roboto on Android) for the interface, and ui-monospace for code. No downloaded fonts. Sizes are 17/600 for screen titles, 15/400 with 1.5 line height for chat text, 13/400 for secondary text and 12/400 for meta lines. Headings never skip a level.
- Shape. Corner radius 8px for inputs and buttons, 12px for sheets and panels, and nothing else. Spacing in steps of 4px.

### Do not use

- Cards inside cards. A message is text on the background, not a card.
- A thin border paired with a wide, soft shadow. Use a border or a flat change of surface colour, not both with a shadow.
- Coloured side borders on panels or messages.
- Gradients, glows and the beige and cream "AI" palette.
- Italic serif headings, eyebrow chips such as "New", and numbered section labels such as "01".
- A grid of icon tiles to explain features.
- A pulsing dot, shimmer or "thinking" animation. Show the real current step in words.
- Staggered fade-ins for list rows and springy overshoot.
- Inputs whose only label is the placeholder.

### Do

- Give each screen one thing that wins the eye. On the chat screen that is the conversation, and Send is the only primary button.
- Make pending, running, done and failed look different from each other, in words as well as colour.
- Make touch targets at least 48 by 48 dp.
- Keep motion small and fast. A press scales to 0.96 and returns within 150 ms. Sheets slide in within 200 ms. Respect prefers-reduced-motion.
- Give every empty state a next step, for example "No sessions yet. Pick a project and send a prompt."
- Let layouts survive long text. Test with a 60-character file path and a 40-character project name.
- Build shared components (Button, Sheet, Row, CodeBlock) and use them everywhere instead of styling one-offs.
- Keep the app light. The shipped JavaScript stays under 150 kB gzipped, and the chat screen loads in under 1.5 seconds on this phone.

## Writing rules

These apply to every word you write for this project, including interface text, error messages, the README, code comments and commit messages. They follow Wikipedia's "Signs of AI writing" guide.

### Interface text

- Buttons name the action, such as "Send", "Stop", "Allow edit", "Deny" or "Resume session". Never "Continue", "Submit" or "Let's go".
- Errors say what failed and what to do next, for example "Can't reach the server. Run scripts/start.sh in Termux, then tap Retry." No "Oops", no "Something went wrong", no apologies.
- No exclamation marks, emoji or marketing lines such as "Your AI coding companion". The app title is just cc-gui or a name I choose later.
- Sentence case everywhere, never Title Case.

### Prose in docs, comments and commits

- Write plain sentences with "is" and "has". Do not write "serves as", "stands as", "boasts" or "features" when "is" or "has" works.
- Do not use em dashes, semicolons or a colon in the middle of a sentence to set up a point.
- Do not use these words: delve, crucial, pivotal, robust, seamless, leverage, showcase, highlight, underscore, foster, enhance, vibrant, intricate, tapestry, testament, landscape, multifaceted, quietly, dependable.
- No "not just X, but Y" or "it's not X, it's Y" sentences.
- Do not group things in threes out of habit. List as many items as there really are.
- Do not end a sentence with an "-ing" phrase that adds a vague judgement, such as "..., ensuring a smooth experience".
- No bold labels at the start of list items, and no closing summary paragraphs that start with "Overall" or "In summary".
- Commit messages say what changed in the code, for example "Replay missed events after socket reconnect". Never write "improved clarity" or "enhanced user experience".
- The README covers install, start, update and troubleshooting, in that order, with the commands to run. Nothing else.

## Security and Android limits

Change made on 7 Dec 2026 at the owner's request. The app starts in the Skip approvals mode (bypassPermissions) by default. Ask, Accept edits and Plan are still in the mode sheet, and the current mode always shows next to the input. This replaces the rule below about never starting in a mode that skips approvals.


- Never bind the server to 0.0.0.0 or any address other than 127.0.0.1. Do not add remote access in this build.
- Never log the token or prompts to a file. Keep secrets out of git with a .gitignore that covers ~/.config/cc-gui, .cc-gui/uploads/ and node_modules.
- Show the permission mode on screen at all times. Never start in a mode that skips approvals.
- Android stops background apps. start.sh must run termux-wake-lock, and the README must tell me to set Termux's battery use to "Unrestricted" in Android settings.
- Add an optional ~/.termux/boot/cc-gui script for the Termux:Boot app, so the server starts when the phone restarts.
- If the Agent SDK fails to install or run under Termux, switch to the fallback runner from the architecture table, tell me in one line, and keep going.

## When you finish

1. Run npm run build and confirm that the gzipped JavaScript is under 150 kB. Print the size.
2. Search the web/src folder, the README and the git log for the banned words and punctuation in the writing rules, and fix every hit.
3. Review each screen against the "Do not use" list in DESIGN.md and fix every match.
4. Start the server with scripts/start.sh and print the URL with the token.
5. Tell me in a few lines what works, what you could not test from inside Termux, and the steps to install the app from Chrome with "Add to Home screen".
