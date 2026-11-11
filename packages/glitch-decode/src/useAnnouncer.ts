import { useEffect, useMemo, useState } from "react";
import { HANDOFF_MS, announcement, type AnnounceMode, type Announcement } from "./announce.ts";

export type Announcer = Announcement & {
  /** True once the visible text is the only copy, and is safe to expose. */
  exposed: boolean;
};

/**
 * Exactly one copy of the reply is available at any moment. While it animates
 * that is the hidden region. Once settled, the region gets the rest of the text
 * and then hands over to the visible text.
 */
export function useAnnouncer(
  settled: boolean,
  settledText: string,
  mode: AnnounceMode,
  waiting = false,
  resetKey?: string | number,
): Announcer {
  // A reply that starts settled has nothing to announce.
  const [handedOver, setHandedOver] = useState(settled);
  const [earlier, setEarlier] = useState(settled ? settledText : "");
  const [lastKey, setLastKey] = useState(resetKey);

  if (!settled && handedOver) setHandedOver(false);
  if (settled && handedOver && earlier !== settledText) setEarlier(settledText);
  if (lastKey !== resetKey) {
    setLastKey(resetKey);
    setEarlier("");
  }

  useEffect(() => {
    if (!settled) return;
    const timer = setTimeout(() => setHandedOver(true), mode === "off" ? 0 : HANDOFF_MS);
    return () => clearTimeout(timer);
  }, [settled, mode]);

  const exposed = settled && handedOver;
  const spoken = useMemo(
    () => announcement(mode, settled, settledText, waiting, earlier),
    [mode, settled, settledText, waiting, earlier],
  );

  return exposed ? { earlier: "", sentences: [], exposed } : { ...spoken, exposed };
}
