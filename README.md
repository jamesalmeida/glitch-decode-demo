# Glitch decode

A small standalone demo of a streaming “glitch decode” for AI chat replies. The leading edge of the answer breaks into symbols, dither blocks, and flat color, split into lime and violet fringes. Each character settles on its own timer, a few settled ones flare back up, and now and then a band of a whole line tears sideways. When the stream finishes, the action row and follow-ups sharpen in.

The reply is a simulated token stream. There is no API key and no model call.

## Run

```bash
npm install
npm run dev
```

Production build:

```bash
npm run build
npm run preview
```

`npm run build` typechecks, then bundles with Vite. `npm run lint` and `npm run typecheck` cover the other checks. `npm test` runs the unit tests and `npm run test:browser` the Playwright tests. See `CONTRIBUTING.md`.

## Deploy

This is a static Vite app. Import the repo on Vercel and leave the defaults (`npm run build`, output `dist`). No environment variables.

## Try it

The coffee prompt plays on load. Type your own question and send it — replies are canned, picked from the wording of the prompt, and streamed in uneven chunks. Some include inline source chips.

Controls under the card:

- **Style** switches the decode preset and replays. Chroma split is the default, tuned frame by frame against the reference clip. Cyberpunk glitch is the muted version: a short scramble in dark gray, medium gray, darker blue, and cyan, with thin lines flickering across it. Scramble (classic) keeps the bright per-character version. Terminal, Soft blur, and Typewriter are the other presets. Each button shows that style's palette as separate color squares.
- **Thin lines** turns the Cyberpunk and Terminal strokes on and off.
- **Split line** turns the sideways glitch on and off. Chroma split tears a band out of a line and shifts it. Cyberpunk nudges the top half of a line and snaps it back.
- **Speed** changes how fast characters settle and how fast the fake tokens arrive.
- **Scramble** is the length of the scramble in characters. In Chroma split it sets how long a character stays live, so the zone shortens when the stream stalls.
- **Glow** is the bloom on that edge only. Chroma split has none by default.
- **Character set** is the glyph alphabet. Mixed is the union of Letters, Digits, Symbols, and Blocks. Chroma is the set from the clip. In Chroma split, `░▒▓` paint as dither blocks and `█` as a flat block of palette color.
- **Replay** (beside the title, and again under the controls) runs the same answer again. The refresh icon on the card cycles to another take when one exists.

`prefers-reduced-motion: reduce` skips the scramble and shows the text plainly.

## Reuse in another React app

The effect is the `glitch-decode` package in `packages/glitch-decode`. It is not on npm yet, so for now build a tarball with `npm run build:package && npm pack -w glitch-decode` and install that.

```tsx
import { GlitchDecodeText, useGlitchDecode } from "glitch-decode";
import "glitch-decode/styles.css";

<GlitchDecodeText
  text={streamedText}
  streamComplete={done}
  resetKey={messageId}
  onSettled={() => setShowActions(true)}
/>
```

`text` is append-only. The reveal never runs ahead of the characters you have passed in. Set `streamComplete` when the upstream stream closes so the last of the scramble can clear. Change `resetKey` to play a new string from the start. Pass `style` to pick another preset. Every other option defaults from that preset.

The hook is the same timing model if you want to render the segments yourself:

```tsx
const { segments, settled, plainText } = useGlitchDecode(streamedText, {
  streamComplete: done,
  resetKey: messageId,
  scrambleWidth: 8,
});
```

Each segment is settled text, a scramble run (real characters plus the glyph cells to paint on top), or a chip. Keep the real scramble characters in the layout and draw the glyphs over them — that is what stops the line from jumping when the alphabet re-rolls.

### Chips

Inline sources are markers in the string, not HTML:

```text
…less than the blend. {{☕|roastlog.co|#1f8f4e}}
```

The marker is `{{emoji|label|#hex}}`. It appears as a chip once the reveal reaches it. `toPlainText()` swaps markers for their labels, which is what the copy button uses.

### Motion

The hook follows `prefers-reduced-motion`. Pass `reducedMotion` to force either path. In a server-rendered app, render the component on the client (`"use client"`, or `ssr: false`) so the media query is read in the browser.

The demo is Vite + React + TypeScript + Tailwind. The package is plain React and CSS. `examples/` has a Next.js App Router app and a Vite app, built against the tarball in CI.
