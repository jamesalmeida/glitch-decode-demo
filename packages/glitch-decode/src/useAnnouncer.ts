import { useEffect, useMemo, useState } from "react";

export type AnnounceMode = "sentences" | "final" | "off";

/** Long enough for the last update to be read before the live region goes away. */
const HANDOFF_MS = 1000;

/** Whole sentences only, so a screen reader is never handed a word in pieces. */
function sentencesOf(text: string, final: boolean): string[] {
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

export type Announcer = {
  /** Contents of the hidden region, one entry per sentence so each is announced once. */
  sentences: string[];
  /** True once the visible text is the only copy, and is safe to expose. */
  exposed: boolean;
};

/**
 * Exactly one copy of the reply is available at any moment. While it animates
 * that is the hidden region. Once settled, the region gets the rest of the text
 * and then hands over to the visible text.
 */
export function useAnnouncer(settled: boolean, settledText: string, mode: AnnounceMode, waiting = false): Announcer {
  // A reply that starts settled has nothing to announce.
  const [handedOver, setHandedOver] = useState(settled);
  if (!settled && handedOver) setHandedOver(false);

  useEffect(() => {
    if (!settled) return;
    const timer = setTimeout(() => setHandedOver(true), mode === "off" ? 0 : HANDOFF_MS);
    return () => clearTimeout(timer);
  }, [settled, mode]);

  const exposed = settled && handedOver;
  const sentences = useMemo(() => {
    if (exposed) return [];
    if (mode === "final") return settled ? [settledText] : [];
    // A placeholder is read once, not on each roll, because its text does not change.
    return sentencesOf(settledText, settled || waiting);
  }, [exposed, mode, settled, settledText, waiting]);

  return { sentences, exposed };
}
