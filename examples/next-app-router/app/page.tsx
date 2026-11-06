import { GlitchDecodeText } from "glitch-decode";
import { CHROMA_PALETTE } from "glitch-decode/core";

/** A server component: the component carries its own "use client", and `/core` is safe to import here. */
export default function Page() {
  return (
    <main>
      <p>Palette: {CHROMA_PALETTE.join(", ")}</p>
      <GlitchDecodeText text="This reply came from a server component." streamComplete />
    </main>
  );
}
