import type { CSSProperties } from "react";
import type { GlitchSegment, GlitchSlice } from "../engine.ts";
import { paintCells, placeSlices, type Box } from "./geometry.ts";

export type GlitchPaintProps = {
  segments: GlitchSegment[];
  slices: GlitchSlice[];
  boxes: Box[];
};

/** The layer drawn over the real text: scramble glyphs, flat blocks, dither, and hairlines. */
export function GlitchPaint({ segments, slices, boxes }: GlitchPaintProps) {
  return (
    <span className="glitch-overlays">
      {paintCells(segments, boxes).map(({ key, className, style, glyph, shade }) => (
        <span key={key} className={className} style={style as CSSProperties}>
          {shade === undefined ? glyph : <i data-shade={shade} />}
        </span>
      ))}
      {placeSlices(segments, boxes, slices).map((slice) => (
        <span
          key={slice.id}
          className="glitch-slice"
          style={
            {
              left: slice.left,
              top: slice.top,
              width: slice.width,
              height: slice.height,
              backgroundColor: slice.color,
              opacity: slice.opacity,
              "--slice": slice.color,
            } as CSSProperties
          }
        />
      ))}
    </span>
  );
}
