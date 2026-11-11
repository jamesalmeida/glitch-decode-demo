import { DECODE_STYLES, GlitchDecodeText, type DecodeStyleId } from "glitch-decode";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ChatCard, type Turn } from "./demo/ChatCard.tsx";
import { Controls } from "./demo/Controls.tsx";
import { SendIcon } from "./demo/icons.tsx";
import { readSettings, writeSettings } from "./demo/playground.ts";
import { COFFEE_PROMPT, SAMPLE_PROMPTS, pickReply } from "./demo/replies.ts";

const MAX_TURNS = 12;

export default function App() {
  const [prompt, setPrompt] = useState(COFFEE_PROMPT);
  const [draft, setDraft] = useState("");
  const [runId, setRunId] = useState(1);
  const [variant, setVariant] = useState(0);
  const [settings, setSettings] = useState(() => readSettings(window.location.search));
  const [history, setHistory] = useState<Turn[]>([]);
  const [status, setStatus] = useState("Streaming text");
  const reply = useMemo(() => pickReply(prompt, variant), [prompt, variant]);

  useEffect(() => {
    window.history.replaceState(null, "", `${window.location.pathname}${writeSettings(settings)}`);
  }, [settings]);

  const send = useCallback(
    (next: string) => {
      const trimmed = next.trim().slice(0, 500);
      if (!trimmed) return;
      setHistory((turns) => [...turns, { id: runId, prompt, reply }].slice(-MAX_TURNS));
      setPrompt(trimmed);
      setDraft("");
      setVariant(0);
      setRunId((id) => id + 1);
    },
    [prompt, reply, runId],
  );

  const replay = useCallback(() => {
    setRunId((id) => id + 1);
  }, []);

  const chooseStyle = useCallback((style: DecodeStyleId) => {
    const preset = DECODE_STYLES[style];
    setSettings((current) => ({
      ...current,
      style,
      charset: preset.charset,
      scrambleWidth: preset.scrambleWidth,
      glow: preset.glow,
      lines: preset.lines,
      splitGlitch: preset.splitGlitch,
    }));
    setRunId((id) => id + 1);
  }, []);

  const regenerate = useCallback(() => {
    setVariant((value) => value + 1);
    setRunId((id) => id + 1);
  }, []);

  return (
    <div className="stage">
      <div className="wash" aria-hidden="true" />
      <div className="relative z-10 mx-auto flex w-full max-w-[1014px] flex-col gap-4 px-4 py-8 sm:px-6 sm:py-12">
        <header className="flex items-end justify-between gap-3 px-1">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-white/45">
              <GlitchDecodeText
                as="span"
                text={status}
                transition="morph"
                variant={settings.style}
                splitGlitch={false}
                reducedMotion={settings.reducedMotion || undefined}
                announce="off"
              />
            </p>
            <h1 className="mt-1 text-lg font-medium tracking-tight text-white/90">
              <GlitchDecodeText
                as="span"
                text="Glitch decode"
                trigger="hover"
                variant={settings.style}
                splitGlitch={false}
                reducedMotion={settings.reducedMotion || undefined}
                announce="off"
              />
            </h1>
          </div>
          <button type="button" className="replay" onClick={replay}>
            Replay
          </button>
        </header>
        <ChatCard
          history={history}
          prompt={prompt}
          reply={reply}
          runId={runId}
          settings={settings}
          onRegenerate={regenerate}
          onFollowUp={send}
          onStatus={setStatus}
        />
        <form
          className="composer"
          onSubmit={(event) => {
            event.preventDefault();
            send(draft);
          }}
        >
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Ask something else"
            aria-label="Prompt"
            enterKeyHint="send"
            autoComplete="off"
          />
          <button type="submit" className="send" disabled={!draft.trim()} aria-label="Send">
            <SendIcon />
          </button>
        </form>
        <div className="samples">
          {SAMPLE_PROMPTS.map((sample) => (
            <button
              key={sample}
              type="button"
              aria-pressed={sample === prompt}
              onClick={() => send(sample)}
            >
              {sample}
            </button>
          ))}
        </div>
        <Controls settings={settings} onChange={setSettings} onStyle={chooseStyle} onReplay={replay} />
        <p className="footnote">Simulated token stream. No API key, no model calls.</p>
      </div>
    </div>
  );
}
