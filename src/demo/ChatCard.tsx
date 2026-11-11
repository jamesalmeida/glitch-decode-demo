import { GlitchDecodeText, toPlainText } from "glitch-decode";
import { GlitchMarkdown } from "glitch-decode/markdown";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { ChevronIcon, CopyIcon, FollowIcon, RefreshIcon, ThumbIcon } from "./icons.tsx";
import { charIntervalFor, type DecodeSettings } from "./playground.ts";
import type { DemoReply } from "./replies.ts";
import { useSimulatedStream } from "./useSimulatedStream.ts";

export type Turn = { id: number; prompt: string; reply: DemoReply };

type ChatCardProps = {
  /** Finished turns, which show at once and cost nothing per frame. */
  history: Turn[];
  prompt: string;
  reply: DemoReply;
  runId: number;
  settings: DecodeSettings;
  onRegenerate: () => void;
  onFollowUp: (prompt: string) => void;
  onStatus: (status: string) => void;
};

/** Keep the end of the reply in view as it grows, unless the reader has scrolled up. */
function useFollowReply(runId: number) {
  const replyRef = useRef<HTMLDivElement>(null);
  const following = useRef(true);

  useEffect(() => {
    following.current = true;
    const stop = (event: Event) => {
      if (!(event instanceof WheelEvent) || event.deltaY < 0) following.current = false;
    };
    window.addEventListener("wheel", stop, { passive: true });
    window.addEventListener("touchmove", stop, { passive: true });
    return () => {
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchmove", stop);
    };
  }, [runId]);

  const follow = useCallback(() => {
    const node = replyRef.current;
    if (!node || !following.current) return;
    const overflow = node.getBoundingClientRect().bottom - (window.innerHeight - 24);
    if (overflow > 0) window.scrollBy(0, overflow);
  }, []);

  return { replyRef, follow };
}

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

export function ChatCard({ history, prompt, reply, runId, settings, onRegenerate, onFollowUp, onStatus }: ChatCardProps) {
  const { style, speed, scrambleWidth, glow, charset, lines, splitGlitch, intensity, profile, light, thinking } = settings;
  const speedRef = useRef(speed);
  useLayoutEffect(() => {
    speedRef.current = speed;
  });
  const stream = useSimulatedStream(reply.text, runId, speedRef as RefObject<number>, profile, thinking);
  const [settledRun, setSettledRun] = useState(-1);
  const [leaving, setLeaving] = useState(false);
  const settled = settledRun === runId;
  const plain = toPlainText(stream.text);
  const { replyRef, follow } = useFollowReply(runId);
  const colorScheme = light ? "light" : "dark";
  const reducedMotion = settings.reducedMotion || undefined;

  const shared = {
    text: stream.text,
    variant: style,
    streamComplete: stream.done,
    resetKey: runId,
    charIntervalMs: charIntervalFor(style, speed),
    scrambleWidth,
    glow,
    charset,
    intensity,
    colorScheme,
    reducedMotion,
    exiting: leaving,
    className: "reply",
    onProgress: follow,
    onSettled: () => setSettledRun(runId),
    onExited: () => {
      setLeaving(false);
      onRegenerate();
    },
  } as const;

  const status = stream.failed ? "Stream failed" : settled ? "Settled" : stream.text ? "Streaming text" : "Thinking";
  useEffect(() => onStatus(status), [status, onStatus]);

  return (
    <article className="card" data-run={runId} data-light={light ? "true" : undefined} aria-label="Chat">
      {history.map((turn) => (
        <div key={turn.id} className="turn">
          <div className="user-row">
            <p className="user-bubble">{turn.prompt}</p>
          </div>
          {turn.reply.markdown ? (
            <GlitchMarkdown text={turn.reply.text} animate={false} colorScheme={colorScheme} className="reply" />
          ) : (
            <GlitchDecodeText text={turn.reply.text} animate={false} colorScheme={colorScheme} className="reply" />
          )}
        </div>
      ))}
      <div className="user-row">
        <p className="user-bubble">{prompt}</p>
      </div>
      {reply.markdown ? (
        <div ref={replyRef}>
          <GlitchMarkdown {...shared} />
        </div>
      ) : (
        <GlitchDecodeText
          {...shared}
          ref={replyRef}
          lines={lines}
          splitGlitch={splitGlitch}
          placeholder={thinking ? "Thinking" : undefined}
        />
      )}
      {stream.failed && settled ? <p className="stream-note">The stream failed here, and the reply still settled.</p> : null}
      {settled && !leaving ? (
        <AfterPanel
          reply={reply}
          plain={plain}
          runId={runId}
          onRegenerate={() => setLeaving(true)}
          onFollowUp={onFollowUp}
        />
      ) : null}
    </article>
  );
}
