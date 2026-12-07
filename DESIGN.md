# Design

The app is a work tool. It looks calm and plain, like a good terminal or a text editor.

## Tokens

Every value is a CSS variable in web/src/tokens.css. Components use the variables and nothing else.

### Colour

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| --bg | #ffffff | #121314 | page background |
| --surface | #f2f3f5 | #1d1f21 | sheets, inputs, code |
| --surface-2 | #e6e8eb | #2a2d30 | pressed rows, tool rows |
| --border | #80868f | #6b7178 | borders on inputs and sheets (3:1 or more) |
| --text | #16181b | #e8eaed | body text |
| --text-2 | #4e555d | #a9afb6 | secondary and meta text (4.5:1 or more) |
| --accent | #3b6fd8 | #7aa2f0 | the one primary action per screen |
| --on-accent | #ffffff | #0e1420 | text on the accent |
| --ok | #1d7a3e | #5cc082 | success only |
| --wait | #8a5a00 | #e0b050 | waiting only |
| --err | #c0262d | #f07a7f | errors only |
| --add-bg / --del-bg | tinted green and red | tinted green and red | diff lines, always with + and - |

The theme follows the system setting through prefers-color-scheme.
Text never sits on a gradient.

### Type

The interface uses the system font (Roboto on Android). Code uses ui-monospace. No fonts are downloaded.

| Token | Size / weight | Use |
| --- | --- | --- |
| --fs-title | 17 / 600 | screen titles |
| --fs-body | 15 / 400, line height 1.5 | chat text |
| --fs-2 | 13 / 400 | secondary text |
| --fs-meta | 12 / 400 | meta lines |

Headings never skip a level.

### Shape and space

Inputs and buttons have an 8px radius (--r-control). Sheets and panels have a 12px radius (--r-panel). There are no other radii.
Spacing uses steps of 4px (--s1 4px, --s2 8px, --s3 12px, --s4 16px, --s6 24px, --s8 32px).
Touch targets are at least 48 by 48 dp (--tap 48px).

### Motion

A press scales to 0.96 and returns within 150 ms. Sheets slide in within 200 ms.
With prefers-reduced-motion the app has no motion at all.

## Do not use

- Cards inside cards. A message is text on the background, not a card.
- A thin border paired with a wide, soft shadow. Use a border or a flat change of surface colour.
- Coloured side borders on panels or messages.
- Gradients, glows and the beige and cream "AI" palette.
- Italic serif headings, eyebrow chips such as "New", and numbered section labels such as "01".
- A grid of icon tiles to explain features.
- A pulsing dot, shimmer or "thinking" animation. The status line shows the real current step in words.
- Staggered fade-ins for list rows and springy overshoot.
- Inputs whose only label is the placeholder.

## Do

- Each screen has one thing that wins the eye. On the chat screen that is the conversation, and Send is the only primary button.
- Pending, running, done and failed look different from each other, in words as well as colour.
- Touch targets are at least 48 by 48 dp.
- Motion is small and fast and respects prefers-reduced-motion.
- Every empty state names a next step, for example "No sessions yet. Pick a project and send a prompt."
- Layouts survive a 60-character file path and a 40-character project name.
- Shared components (Button, Sheet, Row, CodeBlock) are used everywhere instead of one-off styles.
- The shipped JavaScript stays under 150 kB gzipped, and the chat screen loads in under 1.5 seconds.

## Website

The site in docs/ uses the same colours, radii and spacing as the app. It adds a rule colour (--rule, #d9dce0 light and #2f3236 dark) for section lines that are not controls. Its type sizes are larger because it is read, not worked in.

| Token | Size / weight | Use |
| --- | --- | --- |
| --fs-display | 34 to 52px / 700 | the one page heading |
| --fs-h2 | 24 to 32px / 700 | section headings |
| --fs-h3 | 18px / 650 | setup step headings |
| --fs-lead | 19px / 400 | the line under the page heading |
| --fs-body | 17px / 400, line height 1.6 | body text |
| --fs-small | 14px / 400 | captions and fine print |

The app pictures on the site are HTML copies of real screens, drawn with the app's own tokens. They are not screenshots, so they stay sharp and follow the reader's theme.
