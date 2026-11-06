/** Named glyph alphabets. Mixed is always the union of these, so a new set is included automatically. */
export const CHARSET_PARTS = [
  { id: "letters", label: "Letters", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ" },
  { id: "digits", label: "Digits", value: "0123456789" },
  { id: "symbols", label: "Symbols", value: "&@</#=%*+$^~" },
  { id: "blocks", label: "Blocks", value: "█▓▒░▄▀■" },
] as const;

export function unionCharsets(values: readonly string[]): string {
  const seen = new Set<string>();
  let out = "";
  for (const value of values) {
    for (const ch of value) {
      if (seen.has(ch) || /\s/.test(ch)) continue;
      seen.add(ch);
      out += ch;
    }
  }
  return out;
}

export const MIXED_CHARSET = unionCharsets(CHARSET_PARTS.map((part) => part.value));

/** Sampled from the reference clip. No letters: the only letters on screen are the real ones. */
export const CHROMA_CHARSET = "01<>/\\=+*#%&░▒▓█";

export const CHARSET_PRESETS = [
  { id: "mixed", label: "Mixed", value: MIXED_CHARSET },
  ...CHARSET_PARTS,
  { id: "chroma", label: "Chroma", value: CHROMA_CHARSET },
] as const;
