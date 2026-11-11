# glitch-decode

A streaming "glitch decode" text reveal for AI chat replies. The edge of the reply breaks into symbols, dither blocks, and flat color, then settles into the real text. The real characters stay in the layout the whole time, so lines never jump.

Works with React 18 and 19, with no runtime dependencies. There are also entries for plain JavaScript and a web component.

## Install

```bash
npm install glitch-decode
```

```tsx
import { GlitchDecodeText } from "glitch-decode";
import "glitch-decode/styles.css";

<GlitchDecodeText text={text} streamComplete={done} resetKey={message.id} />;
```

- `text` is the reply so far. The reveal never runs ahead of it.
- `streamComplete` says the stream has ended, including after an error or abort.
- `resetKey` starts over for a new reply.

Import the stylesheet after any CSS reset. It sits in a CSS layer named `glitch-decode`, so your own styles win.

## Recipes

### Next.js App Router

The component carries its own `"use client"`, so a server component can render it. Import the stylesheet in the root layout. `glitch-decode/core` has no React in it, and is safe to use on the server.

```tsx
// app/layout.tsx
import "glitch-decode/styles.css";
```

### Chat history

Finished messages should not replay. `animate={false}` shows the text on the first render, including in server output, and costs nothing per frame.

```tsx
{messages.map((message) => (
  <GlitchDecodeText
    key={message.id}
    text={message.text}
    animate={message.id === liveMessageId}
    streamComplete={message.done}
    resetKey={message.id}
  />
))}
```

Base `animate` on whether a message arrived in this session, not on whether it is still streaming. Going from `true` to `false` jumps to the end, which is useful as a skip button but would cut the reveal short here.

### Vercel AI SDK

```tsx
const { messages, status } = useChat();

{messages.map((message) =>
  message.parts.map((part, index) =>
    part.type === "text" ? (
      <GlitchDecodeText
        key={`${message.id}-${index}`}
        text={part.text}
        resetKey={message.id}
        streamComplete={part.state === "done" || status === "ready" || status === "error"}
      />
    ) : null,
  ),
)}
```

`part.state` is optional, and without `error` in that check a failed reply never settles.

### Any stream, in one line

`GlitchDecodeStream` takes a `fetch` promise, a `Response`, a `ReadableStream`, or an async iterable. Errors and aborts still settle the reply.

```tsx
import { GlitchDecodeStream } from "glitch-decode/stream";

<GlitchDecodeStream source={(signal) => fetch("/api/chat", { method: "POST", body, signal })} resetKey={message.id} />;
```

The function runs once per `resetKey`, so writing it inline is safe. Pass `signal` along, so an abort or a new `resetKey` cancels the request. A function cannot cross from a server component, so render this from a client component. For Server-Sent Events, pull the text out of each event:

```tsx
<GlitchDecodeStream
  source={(signal) => fetch("/api/chat", { signal })}
  format="sse"
  selectText={(data) => (data === "[DONE]" ? null : JSON.parse(data).delta)}
  onError={report}
/>
```

A provider SDK's async iterator works directly:

```tsx
<GlitchDecodeStream source={() => textChunksOf(client.messages.stream(request))} />
```

`useTextStream(source, options)` is the same thing as a hook, and returns `{ text, done, error, abort }`. It batches to one update per frame. To restart it, change `streamKey`. `readText(source, options)` is an async generator with no React.

### Markdown

```bash
npm install react-markdown remark-gfm remend
```

```tsx
import { GlitchMarkdown } from "glitch-decode/markdown";

<GlitchMarkdown text={markdown} streamComplete={done} resetKey={message.id} />;
```

Open syntax is held back or closed as it streams, so raw `**` never flashes. Blocks stay out of the DOM until the reveal reaches them, and code blocks reveal plainly, so they stay readable. Pass `scrambleCode` to change that. `remarkPlugins`, `rehypePlugins`, and `components` go to `react-markdown`.

Line tears are off here, since a tear renders the content twice. `{{…}}` chip markers stay literal in Markdown.

### Status labels

`transition="morph"` scrambles one string straight into another. Only the part that changed moves.

```tsx
<GlitchDecodeText as="span" text={status} transition="morph" variant="terminal" />
```

### Headings and buttons

`trigger` plays on demand. Until then the full text shows, including in server output, and the element does not change size.

```tsx
<GlitchDecodeText as="h1" text="Decode the future" trigger="inView" />
<GlitchDecodeText as="span" text="Hover me" trigger="hover" />
```

`hover` also plays on keyboard focus. `manual` waits for `replay()` on the handle.

### Waiting and leaving

```tsx
<GlitchDecodeText text={text} placeholder="Thinking" streamComplete={done} />
<GlitchDecodeText text={text} exiting={isRemoving} onExited={remove} />
```

`placeholder` scrambles until the first text arrives, then dissolves into the reply. Pass `true` for a row of noise with no words. `exiting` runs the reveal backward in at most 400 ms.

### Streaming without re-rendering the parent

Leave out `text`, and stream through the handle. `onProgress` fires after layout, so it is a good place to keep a chat scrolled.

```tsx
const reply = useRef<GlitchDecodeHandle>(null);

<GlitchDecodeText handleRef={reply} onProgress={() => scrollToBottom()} />;

for await (const chunk of stream) reply.current?.append(chunk);
reply.current?.finish();
```

The handle also has `skip()`, `replay()`, and `scramble()`. `ref` is the root element, as usual.

### Without React

```ts
import { mount } from "glitch-decode/dom";
import "glitch-decode/styles.css";

const view = mount(document.querySelector("#reply"), { variant: "chroma" });

for await (const chunk of stream) view.append(chunk);
view.finish();
view.destroy();
```

Or as a web component, which uses light DOM so your fonts and stylesheet apply normally. Without a bundler, load `styles.css` with a `<link>`.

```html
<script type="module">
  import "glitch-decode/element";
</script>

<glitch-decode variant="chroma" text="Decoding…"></glitch-decode>
```

Attributes cover the simple options, in kebab case. A `text` attribute counts as the whole reply, unless you add `streaming`. Strings passed to `.append()` stream in, `.finish()` ends the reply, the `exiting` attribute dissolves it, and it dispatches `settled`, `progress`, and `exited` events. In Vue:

```vue
<template>
  <div ref="host" />
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { mount } from "glitch-decode/dom";
import "glitch-decode/styles.css";

const props = defineProps(["text", "done"]);
const host = ref();
let view;

onMounted(() => (view = mount(host.value, { text: props.text, streamComplete: props.done })));
watch(() => [props.text, props.done], ([text, done]) => view.setOptions({ text, streamComplete: done }));
onBeforeUnmount(() => view.destroy());
</script>
```

## Props

`GlitchDecodeText` takes these, plus anything the root element takes. `style` is normal CSS.

| Prop | Default | |
| --- | --- | --- |
| `text` | | The reply so far. Leave it out to stream through `handleRef`. |
| `variant` | `"chroma"` | A preset id, or your own preset object. |
| `streamComplete` | `false` | The stream has ended. |
| `resetKey` | | Change it to start over. |
| `animate` | `true` | `false` for finished text. |
| `as` | `"div"` | The root element. |
| `onSettled` | | Fires once per run, when the scramble clears or `skip()` ends it. Not called when nothing played. |
| `onProgress` | | `{ revealed, total, settled }`, after layout, at most once a frame. |
| `onExited` | | Fires once, when `exiting` finishes. |
| `maxLagMs` | `1500` | The longest the reveal may trail the text. `Infinity` keeps a fixed speed. |
| `intensity` | `1` | 0 to 1, for a calmer effect. 0 is a plain reveal. |
| `colorScheme` | `"dark"` | `"dark"`, `"light"`, or `"auto"`, which picks the palette. |
| `palette` | preset | Colors for fringes, flat blocks, and bars. |
| `transition` | `"reveal"` | `"morph"` to scramble old text into new text. |
| `placeholder` | | Scramble this until the first text arrives. |
| `exiting` | `false` | Dissolve back into noise. |
| `trigger` | `"mount"` | `"inView"`, `"hover"`, or `"manual"`. |
| `reserveSpace` | | Hold space for unrevealed text. On by default with a trigger. |
| `announce` | `"sentences"` | `"final"` reads the reply once at the end. `"off"` adds no live region. |
| `chips` | `true` | `false` keeps markers as plain text. An array adds chips as data. |
| `renderChip` | | Your own chip. Keep `phase` on it as `data-phase`. |
| `seed` | | Makes every random choice repeatable. |
| `sparks` | `true` | Let finished characters flare up in Chroma split. |
| `reducedMotion` | system | Forces the plain path either way. |
| `handleRef` | | `append`, `finish`, `skip`, `replay`, and `scramble`. |

### Styles

Chroma split is the default. The others are `cyberpunk`, `classic`, `terminal`, `soft`, `typewriter`, `redact`, `katakana`, `binary`, and `static`. Each preset sets the defaults for the options below, and not every option applies to every style:

| Option | Chroma split | Cyberpunk, Static | Classic, Terminal, Redact, Katakana, Binary | Soft blur | Typewriter |
| --- | --- | --- | --- | --- | --- |
| `charIntervalMs` | yes, default 11 | yes, default 16 | yes, default 16 | yes, default 16 | yes, default 16 |
| `scrambleWidth` | sets lifetime | window size | window size | window size | window size |
| `scrambleIntervalMs` | yes | yes | yes | no visible effect | no visible effect |
| `charset` | yes | yes | yes | no | no |
| `highlightChance` | no | yes | yes | no | no |
| `lines` | no | yes | no | no | no |
| `splitGlitch` | tear | nudge | nudge | nudge | nudge |
| `glow` | yes | yes | yes | yes | no |

`charset` accepts emoji. In Chroma split, `░▒▓` paint as dither blocks and `█` as a flat block of palette color.

### Chips

Inline sources are markers in the string. All three fields are required, so template syntax like `{{ name|upper }}` stays literal. A fourth field makes the chip a link, and only `http:` and `https:` are accepted, because this text can come from a model.

```text
Costs less than the blend. {{☕|roastlog.co|#1f8f4e}}
See the guide. {{☕|roastlog.co|#1f8f4e|https://roastlog.co/guide}}
```

If citations arrive as separate data, pass them as data. `at` is a position in the plain text:

```tsx
<GlitchDecodeText text={text} chips={[{ at: 42, emoji: "☕", label: "roastlog.co", color: "#1f8f4e", href: url }]} />
```

`toPlainText(source)` swaps markers for their labels, which is what a copy button wants.

## Things that are easy to get wrong

- **Always set `streamComplete`, including on errors and aborts.** Otherwise the reply never settles, and screen readers keep the hidden copy. `GlitchDecodeStream` does this for you.
- **Text is meant to grow.** Changing it to something else rewinds to the part that matches and reveals the rest. To start over, change `resetKey`.
- **Wait for `onSettled` before showing follow-up UI.** The reveal can trail the stream.
- **`animate={false}` wins over `transition="morph"`.** Text with no animation just swaps.

## Theming

Text follows the color you give it, so cells match your reply. `colorScheme="light"` switches to palettes that read on white, and `palette` overrides them.

```tsx
import { defineDecodeStyle } from "glitch-decode";

const brand = defineDecodeStyle({
  extends: "chroma",
  label: "Acme",
  palette: ["#ff5500", "#0055ff", "#f4f4f4"],
  charset: "ACME01",
});

<GlitchDecodeText variant={brand} text={text} />;
```

A stylesheet can set these on the component, or on anything around it:

| Variable | |
| --- | --- |
| `--glitch-color-a`, `--glitch-color-b` | The Chroma split fringes |
| `--glitch-glow-a`, `--glitch-glow-b` | Near and far bloom |
| `--glitch-chip-bg`, `--glitch-chip-fg` | Chip colors |

Flat blocks and hairlines are drawn from the palette, so use `palette` for those.

## Accessibility

There is exactly one copy of the reply for assistive tech at any moment. While a reply animates, the visible text is hidden and a hidden region holds the finished sentences, so a screen reader hears each one once. A second after settling, the region clears and the visible text takes over. A replay or a continuation only announces what is new.

If your app already wraps messages in `role="log"`, pass `announce="off"`, or the reply is announced twice.

`prefers-reduced-motion` skips the scramble and shows text at once. Every `trigger` becomes a no-op, and `exiting` skips straight to `onExited`. For people who are sensitive to flicker but have not set that, offer `intensity`. A click handler that calls `skip()` helps with WCAG 2.2.2.

## Rendering it yourself

`useGlitchDecode` runs the reveal, and the paint layer is exported, so a custom renderer can reach the same look:

```tsx
import { GlitchPaint, GlitchText, useCellBoxes, useGlitchDecode } from "glitch-decode";

function MyBubble({ text, done }: { text: string; done: boolean }) {
  const decoded = useGlitchDecode(text, { streamComplete: done });
  const flowRef = useRef<HTMLDivElement>(null);
  const { boxes, measured, register } = useCellBoxes(flowRef, decoded.segments);

  return (
    <div className={measured ? "glitch-decode is-measured" : "glitch-decode"}>
      <div className="glitch-flow" ref={flowRef}>
        <GlitchText segments={decoded.segments} register={register} />
        <GlitchPaint segments={decoded.segments} slices={decoded.slices} boxes={boxes} />
      </div>
    </div>
  );
}
```

Each segment is finished text, a scramble run, a chip, or blank space. Keep the real scramble characters in the layout and draw the glyphs over them, which is what stops the line from jumping. `useLineTear` adds the sideways tears.

`createDecoder` from `glitch-decode/core` is the same reveal with no React and no DOM. Pass your own scheduler, or drive it with `advance()`:

```ts
const decoder = createDecoder({ variant: "cyberpunk", seed: 42, text: "hello", streamComplete: true });
while (!decoder.getSnapshot().settled) decoder.advance(16);
```

## Testing and server rendering

In Jest or Vitest with jsdom, it renders with no stubs. Pass `animate={false}` to get the text on the first render. For screenshot tests, pass `seed` as well, so a run always makes the same choices.

On the server, a live reply renders empty, because nothing has been revealed yet, and starts playing after hydration. Finished text with `animate={false}` and anything with a `trigger` render in full. The reduced-motion query is only known in the browser, so server output follows `animate`.

## License

MIT © James Almeida. You can use it in commercial and private apps, modify it, and ship it. If you redistribute the code, keep the copyright notice and the license text with it. A visible credit in your app is welcome but not required.
