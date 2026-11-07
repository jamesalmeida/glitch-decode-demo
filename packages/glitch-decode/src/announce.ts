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

/** What the hidden region should hold right now. */
export function announcement(mode: AnnounceMode, settled: boolean, settledText: string, waiting: boolean): string[] {
  if (mode === "final") return settled ? [settledText] : [];
  // A placeholder is read once, not on each roll, because its text does not change.
  return sentencesOf(settledText, settled || waiting);
}
