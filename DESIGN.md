# Design

The app is a work tool that should feel good to hold. Ink on paper, or white on black: monochrome surfaces, large tight type, pill controls and hairline edges. Colour is kept for meaning only.

## Tokens

Every value is a CSS variable in web/src/tokens.css. Components use the variables and nothing else. The website in docs/ copies the same values.

### Colour

| Token | Dark | Light | Use |
| --- | --- | --- | --- |
| --bg | #050505 | #fafaf8 | page background |
| --surface | #101010 | #f0f0ed | sheets, the prompt dock, code, tool rows |
| --surface-2 / -3 | #1a1a1a / #242424 | #e7e7e3 / #dcdcd7 | user messages, pressed states, quiet buttons |
| --hairline | white 8% | black 9% | edges that are not controls |
| --border | #5c5c5c | #8a8a86 | edges of inputs (3:1 or more) |
| --text | #f4f4f2 | #0b0b0a | body text |
| --text-2 / -3 | #9b9b98 / #7d7d7a | #575754 / #6b6b67 | secondary and meta text (4.5:1 or more) |
| --accent | #f4f4f2 | #0b0b0a | the one primary action per screen: a white or black pill |
| --signal | #ff6a3d | #e8501f | marks on the live phone screen only |
| --ok / --wait / --err | green / amber / red | darker versions | status only, always with a word |

There is no blue and no brand hue. The accent is the ink colour itself.
The theme follows the system. Settings has a System, Light and Dark switch, stored in localStorage and applied as data-theme on the root element.

### Type

Host Grotesk and Fragment Mono (SIL Open Font License), shipped in web/public/fonts and docs/fonts. Titles use weight 600 and -0.02em tracking. The website's display type uses weight 500 and about -0.05em tracking.

| Token | Size / weight | Use |
| --- | --- | --- |
| --fs-title | 17 / 600 | screen titles |
| --fs-body | 15 / 400, line height 1.55 | chat text |
| --fs-2 | 13 / 400 | secondary text |
| --fs-meta | 12 / 400 | meta lines |

### Shape and space

Buttons, chips and toggles are pills (--r-pill). Inputs, code and tool rows have a 14px radius (--r-control). Sheets and the prompt dock have a 24px radius (--r-panel). User messages are bubbles with one tight corner.
Spacing uses steps of 4px. Touch targets are at least 48 by 48 dp (--tap 48px).

### Motion

A press scales to 0.96 and returns within 150 ms. Sheets slide up from the bottom edge in 300 ms and back down in 200 ms when closed.
A new screen slides in 14 px from the right, and new chat items rise 8 px into place, both within 200 ms.
The current step and a tool's status word fade over when they change, within 160 ms. Colour and border changes ease over 160 ms instead of jumping.
Everything moves once toward rest, and the motion lives in web/src/motion.css.
With prefers-reduced-motion the app has no motion at all.

## Do not use

- Cards inside cards. A message is text on the background, not a card.
- Shadows. Use a hairline or a flat change of surface colour.
- Coloured side borders on panels or messages.
- Coloured gradients, the beige and cream "AI" palette, and blue or purple accents. The only gradients are the fade behind the prompt dock and, on the website, one soft neutral glow behind the hero phone.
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

The site in docs/ uses the same colours, fonts and radii as the app and follows the system theme. Its type is much larger because it is read, not worked in. The hero is centred: a display heading whose second line is a quieter grey, a lead line, two pill buttons, and a framed phone with a soft neutral glow on the horizon behind it. The footer ends with a large faded wordmark.

| Token | Size / weight | Use |
| --- | --- | --- |
| --fs-display | 48 to 120px / 500, -0.055em | the one page heading |
| --fs-h2 | 32 to 56px / 500, -0.045em | section headings |
| --fs-lead | 18 to 21px / 400 | the line under the page heading |
| --fs-body | 17px / 400, line height 1.6 | body text |
| --fs-small | 14px / 400 | captions and fine print |

The app pictures on the site are HTML copies of real screens, drawn with the app's own tokens. They are not screenshots, so they stay sharp and follow the reader's theme.
