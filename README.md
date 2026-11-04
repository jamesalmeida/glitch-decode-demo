# Glitch decode

A small standalone demo of a streaming “glitch decode” for AI chat replies. The leading edge of the answer is a short scramble of glowing glyphs. Characters behind that edge settle immediately into plain text. When the stream finishes, the glow stops and the action row and follow-ups fade in.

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

`npm run build` typechecks, then bundles with Vite. `npm run lint` and `npm run typecheck` cover the other checks. `npm run test` checks the decode window math.

## Deploy

This is a static Vite app. Import the repo on Vercel and leave the defaults (`npm run build`, output `dist`). No environment variables.

## Try it

The coffee prompt plays on load. Type your own question and send it — replies are canned, picked from the wording of the prompt, and streamed in uneven chunks. Some include inline source chips.

Controls under the card:

- **Style** switches the decode preset and replays. Cyberpunk glitch is the default. Thin lines flicker across the scramble in dark gray, medium gray, darker blue, and cyan. Split line occasionally cuts a streaming line in half and nudges the top half sideways, then snaps it back. Both are on for Cyberpunk and off when the system asks for reduced motion. Scramble (classic) keeps the bright per-character version. Terminal, Soft blur, and Typewriter are the other presets. Each button shows that style's palette as separate color squares.
- **Speed** changes how fast characters settle and how fast the fake tokens arrive.
- **Scramble** is the width of the glowing edge.
- **Glow** is the bloom on that edge only.
- **Character set** is the glyph alphabet. Mixed is the union of Letters, Digits, Symbols, and Blocks.
- **Replay** (beside the title, and again under the controls) runs the same answer again. The refresh icon on the card cycles to another take when one exists.

`prefers-reduced-motion: reduce` skips the scramble and shows the text plainly.

## Reuse in another React app

The effect lives in `src/glitch` and does not depend on the demo page. Copy that folder. `GlitchDecodeText` imports its CSS itself.

```tsx
import { GlitchDecodeText, useGlitchDecode } from "./glitch";

<GlitchDecodeText
  text={streamedText}
  style="cyberpunk"
  streamComplete={done}
  resetKey={messageId}
  scrambleWidth={9}
  charIntervalMs={16}
  glow={0.8}
  onSettled={() => setShowActions(true)}
/>
```

`text` is append-only. The reveal never runs ahead of the characters you have passed in. Set `streamComplete` when the upstream stream closes so the last scramble window can clear. Change `resetKey` to play a new string from the start.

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

Framework here is Vite + React + TypeScript + Tailwind. The glitch folder itself is plain React and CSS, so it drops into Next.js as a client component.
