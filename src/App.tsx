import { useCallback, useMemo, useState } from "react";
import { ChatCard } from "./demo/ChatCard.tsx";
import { Controls, type DecodeSettings } from "./demo/Controls.tsx";
import { SendIcon } from "./demo/icons.tsx";
import { COFFEE_PROMPT, SAMPLE_PROMPTS, pickReply } from "./demo/replies.ts";
import { DECODE_STYLES, DEFAULT_STYLE, type DecodeStyleId } from "./glitch/styles.ts";

const INITIAL_PRESET = DECODE_STYLES[DEFAULT_STYLE];

const INITIAL_SETTINGS: DecodeSettings = {
  style: INITIAL_PRESET.id,
  speed: 1,
  scrambleWidth: INITIAL_PRESET.scrambleWidth,
  glow: INITIAL_PRESET.glow,
  charset: INITIAL_PRESET.charset,
  lines: INITIAL_PRESET.lines,
  splitGlitch: INITIAL_PRESET.splitGlitch,
};

export default function App() {
  const [prompt, setPrompt] = useState(COFFEE_PROMPT);
  const [draft, setDraft] = useState("");
  const [runId, setRunId] = useState(1);
  const [variant, setVariant] = useState(0);
  const [settings, setSettings] = useState(INITIAL_SETTINGS);
  const reply = useMemo(() => pickReply(prompt, variant), [prompt, variant]);

  const send = useCallback((next: string) => {
    const trimmed = next.trim().slice(0, 500);
    if (!trimmed) return;
    setPrompt(trimmed);
    setDraft("");
    setVariant(0);
    setRunId((id) => id + 1);
  }, []);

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
              Streaming text
            </p>
            <h1 className="mt-1 text-lg font-medium tracking-tight text-white/90">Glitch decode</h1>
          </div>
          <button type="button" className="replay" onClick={replay}>
            Replay
          </button>
        </header>
        <ChatCard
          key={runId}
          prompt={prompt}
          reply={reply}
          runId={runId}
          style={settings.style}
          speed={settings.speed}
          scrambleWidth={settings.scrambleWidth}
          glow={settings.glow}
          charset={settings.charset}
          lines={settings.lines}
          splitGlitch={settings.splitGlitch}
          onRegenerate={regenerate}
          onFollowUp={send}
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
