"use client";

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { GlitchDecodeText } from "../glitch/GlitchDecodeText.tsx";
import { toPlainText } from "../glitch/engine.ts";
import type { DecodeStyleId } from "../glitch/styles.ts";
import { ChevronIcon, CopyIcon, FollowIcon, RefreshIcon, ThumbIcon } from "./icons.tsx";
import type { DemoReply } from "./replies.ts";
import { charIntervalFor, useSimulatedStream } from "./useSimulatedStream.ts";

type ChatCardProps = {
  prompt: string;
  reply: DemoReply;
  runId: number;
  style: DecodeStyleId;
  speed: number;
  scrambleWidth: number;
  glow: number;
  charset: string;
  lines: boolean;
  splitGlitch: boolean;
  onRegenerate: () => void;
  onFollowUp: (prompt: string) => void;
};

async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = value;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.left = "-9999px";
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

function SourceStack({ reply }: { reply: DemoReply }) {
  const shown = reply.sources.slice(0, 3);
  return (
    <span className="source-stack" aria-hidden="true">
      {shown.map((source, index) => (
        <span
          key={source.domain}
          className="source-dot"
          style={{ background: source.color, zIndex: shown.length - index }}
        >
          {source.emoji}
        </span>
      ))}
    </span>
  );
}

function AfterPanel({
  reply,
  plain,
  runId,
  onRegenerate,
  onFollowUp,
}: {
  reply: DemoReply;
  plain: string;
  runId: number;
  onRegenerate: () => void;
  onFollowUp: (prompt: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [vote, setVote] = useState<"up" | "down" | null>(null);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = panelRef.current;
    if (!node) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const rect = node.getBoundingClientRect();
    if (rect.bottom > window.innerHeight - 8) {
      node.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "end" });
    }
  }, [runId]);

  return (
    <div className="after show" ref={panelRef}>
      <div className="after-inner">
        <div className="actions">
          <div className="action-group">
            <button
              type="button"
              className="icon-button"
              aria-label={copied ? "Copied" : "Copy reply"}
              onClick={() => {
                void copyText(plain).then((ok) => {
                  if (!ok) return;
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1400);
                });
              }}
            >
              <CopyIcon />
            </button>
            <button type="button" className="icon-button" aria-label="Regenerate" onClick={onRegenerate}>
              <RefreshIcon />
            </button>
            <button
              type="button"
              className={vote === "up" ? "icon-button is-on" : "icon-button"}
              aria-label="Thumbs up"
              aria-pressed={vote === "up"}
              onClick={() => setVote((current) => (current === "up" ? null : "up"))}
            >
              <ThumbIcon />
            </button>
            <button
              type="button"
              className={vote === "down" ? "icon-button is-on" : "icon-button"}
              aria-label="Thumbs down"
              aria-pressed={vote === "down"}
              onClick={() => setVote((current) => (current === "down" ? null : "down"))}
            >
              <ThumbIcon down />
            </button>
          </div>
          {reply.sources.length > 0 ? (
            <button
              type="button"
              className="sources-pill"
              aria-expanded={sourcesOpen}
              onClick={() => setSourcesOpen((open) => !open)}
            >
              <SourceStack reply={reply} />
              <span className="sources-label">
                {reply.sources.length} source{reply.sources.length === 1 ? "" : "s"}
              </span>
              <span className="sources-chevron">
                <ChevronIcon open={sourcesOpen} />
              </span>
            </button>
          ) : null}
        </div>
        {sourcesOpen ? (
          <ul className="source-list">
            {reply.sources.map((source) => (
              <li key={source.domain}>
                <span className="source-dot" style={{ background: source.color }} aria-hidden="true">
                  {source.emoji}
                </span>
                {source.domain}
              </li>
            ))}
          </ul>
        ) : null}
        <p className="follow-label">Follow-ups</p>
        <ul className="follow-list">
          {reply.followUps.map((item) => (
            <li key={item}>
              <button type="button" className="follow-item" onClick={() => onFollowUp(item)}>
                <FollowIcon />
                <span>{item}</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="sr-only" aria-live="polite">
          {copied ? "Copied" : ""}
        </p>
      </div>
    </div>
  );
}

export function ChatCard({
  prompt,
  reply,
  runId,
  style,
  speed,
  scrambleWidth,
  glow,
  charset,
  lines,
  splitGlitch,
  onRegenerate,
  onFollowUp,
}: ChatCardProps) {
  const speedRef = useRef(speed);
  useLayoutEffect(() => {
    speedRef.current = speed;
  });
  const stream = useSimulatedStream(reply.text, runId, speedRef as RefObject<number>);
  const [settledRun, setSettledRun] = useState(-1);
  const settled = settledRun === runId;
  const plain = toPlainText(reply.text);
  const charIntervalMs = charIntervalFor(speed);

  return (
    <article className="card" data-run={runId} aria-label="Chat">
      <div className="user-row">
        <p className="user-bubble">{prompt}</p>
      </div>
      <GlitchDecodeText
        text={stream.text}
        style={style}
        streamComplete={stream.done}
        resetKey={runId}
        charIntervalMs={charIntervalMs}
        scrambleWidth={scrambleWidth}
        glow={glow}
        charset={charset}
        lines={lines}
        splitGlitch={splitGlitch}
        className="reply"
        onSettled={() => setSettledRun(runId)}
      />
      {settled ? (
        <AfterPanel
          reply={reply}
          plain={plain}
          runId={runId}
          onRegenerate={onRegenerate}
          onFollowUp={onFollowUp}
        />
      ) : null}
    </article>
  );
}
