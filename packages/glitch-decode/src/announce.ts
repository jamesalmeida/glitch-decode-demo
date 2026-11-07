export type AnnounceMode = "sentences" | "final" | "off";

/** Long enough for the last update to be read before the live region goes away. */
export const HANDOFF_MS = 1000;

/** Whole sentences only, so a screen reader is never handed a word in pieces. */
export function sentencesOf(text: string, final: boolean): string[] {
  const sentences: string[] = [];
  let start = 0;
  for (const match of text.matchAll(/[.!?…]+["')\]]*\s+|\n+/g)) {
    const end = (match.index ?? 0) + match[0].length;
    sentences.push(text.slice(start, end));
    start = end;
  }
  if (final && start < text.length) sentences.push(text.slice(start));
  return sentences;
}

export type Announcement = {
  /** Text that was already read, or was never new. It stays available, but is not announced again. */
  earlier: string;
  /** New text for the live region. */
  sentences: string[];
};

/**
 * What the hidden copy should hold right now. `earlier` is the text the reader
 * already had, so a replay or a continuation only announces what is new.
 */
export function announcement(
  mode: AnnounceMode,
  settled: boolean,
  settledText: string,
  waiting: boolean,
  earlier: string,
): Announcement {
  const related = settledText.startsWith(earlier) || earlier.startsWith(settledText);
  const known = related ? earlier : "";
  const fresh = settledText.slice(known.length);
  if (mode === "final") return { earlier: known, sentences: settled && fresh ? [fresh] : [] };
  // A placeholder is read once, not on each roll, because its text does not change.
  return { earlier: known, sentences: sentencesOf(fresh, settled || waiting) };
}
