import { useEffect, useMemo, useState } from "react";
import { HANDOFF_MS, announcement, type AnnounceMode } from "./announce.ts";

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
    return exposed ? [] : announcement(mode, settled, settledText, waiting);
  }, [exposed, mode, settled, settledText, waiting]);

  return { sentences, exposed };
}
