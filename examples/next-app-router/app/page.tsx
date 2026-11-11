import { GlitchDecodeText } from "glitch-decode";
import { CHROMA_PALETTE } from "glitch-decode/core";
import { GlitchDecodeStream } from "glitch-decode/stream";

/** A server component: the component carries its own "use client", and `/core` is safe to import here. */
export default function Page() {
  return (
    <main>
      <p>Palette: {CHROMA_PALETTE.join(", ")}</p>
      <GlitchDecodeText text="This reply came from a server component." streamComplete />
      <GlitchDecodeText text="This one is finished, so it is in the server output." animate={false} />
      <GlitchDecodeStream source={null} />
    </main>
  );
}
