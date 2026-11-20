# Glitch decode

A streaming “glitch decode” for AI chat replies, as a library and a demo. The leading edge of the answer breaks into symbols, dither blocks, and flat color, split into lime and violet fringes. Each character settles on its own timer, a few settled ones flare back up, and now and then a band of a whole line tears sideways. When the stream finishes, the action row and follow-ups sharpen in.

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

The coffee prompt plays on load. Type your own question and send it. Replies are canned, picked from the wording of the prompt, and earlier turns stay on screen as finished messages. Some include inline source chips. "Stress test the decoder" has emoji and template syntax in it, and "Show me a Markdown reply" uses `GlitchMarkdown`.

Controls under the card:

- **Style** switches the decode preset and replays. Chroma split is the default, tuned frame by frame against the reference clip. Cyberpunk glitch is the muted version: a short scramble in dark gray, medium gray, darker blue, and cyan, with thin lines flickering across it. Each button shows that style's palette as separate color squares.
- **Thin lines** turns the Cyberpunk and Static strokes on and off.
- **Split line** turns the sideways glitch on and off. Chroma split tears a band out of a line and shifts it. Cyberpunk nudges the top half of a line and snaps it back.
- **Thinking placeholder** waits a moment before the first token, and scrambles a placeholder until it arrives.
- **Light card** switches the card and palettes to a light background.
- **Reduced motion** previews the plain path without changing your OS setting.
- **Stream** changes how the fake tokens arrive. Raw tokens split anywhere, even inside chips and emoji. Stall pauses halfway. Error stops partway and still settles.
- **Speed** changes how fast characters settle and how fast the fake tokens arrive.
- **Scramble** is the length of the scramble in characters. In Chroma split it sets how long a character stays live, so the zone shortens when the stream stalls.
- **Intensity** calms the whole effect with one number.
- **Glow** is the bloom on that edge only. Chroma split has none by default.
- **Character set** is the glyph alphabet. Mixed is the union of Letters, Digits, Symbols, and Blocks. Chroma is the set from the clip. In Chroma split, `░▒▓` paint as dither blocks and `█` as a flat block of palette color.
- **Copy code** gives you the JSX for the current settings. Settings also live in the URL, so a link opens the same setup.
- **Replay** runs the same answer again. The refresh icon on the card dissolves the reply and cycles to another take when one exists.

The label above the title morphs between states with `transition="morph"`, and the title plays on hover.

## Use it in your own app

The effect is the `glitch-decode` package in `packages/glitch-decode`, and its [README](packages/glitch-decode/README.md) has the full docs. It is not on npm yet, so for now build a tarball and install that:

```bash
npm run build:package
npm pack -w glitch-decode
```

`examples/` has a Next.js App Router app, a Vite app, and an AI SDK app, all built against that tarball in CI.

The demo is Vite + React + TypeScript + Tailwind.

## License

MIT. See [LICENSE](LICENSE); the package README explains the terms in plain language.
