import { DEFAULT_CHARSET } from "../glitch/engine.ts";

const PRESETS = [
  { id: "mixed", label: "Mixed", value: DEFAULT_CHARSET },
  { id: "symbols", label: "Symbols", value: "&@</#=%*+$^~" },
  { id: "digits", label: "Digits", value: "0123456789" },
  { id: "blocks", label: "Blocks", value: "█▓▒░#%=&@" },
];

export type DecodeSettings = {
  speed: number;
  scrambleWidth: number;
  glow: number;
  charset: string;
};

type ControlsProps = {
  settings: DecodeSettings;
  onChange: (settings: DecodeSettings) => void;
  onReplay: () => void;
};

export function Controls({ settings, onChange, onReplay }: ControlsProps) {
  const ms = Math.round(16 / Math.max(0.25, settings.speed));
  return (
    <section className="controls" aria-label="Effect controls">
      <label className="control">
        <span className="control-label">
          Speed <span className="control-value">{settings.speed.toFixed(2)}× · {ms} ms</span>
        </span>
        <input
          type="range"
          min={0.5}
          max={2.2}
          step={0.05}
          value={settings.speed}
          onChange={(event) => onChange({ ...settings, speed: Number(event.target.value) })}
        />
      </label>
      <label className="control">
        <span className="control-label">
          Scramble <span className="control-value">{settings.scrambleWidth} chars</span>
        </span>
        <input
          type="range"
          min={3}
          max={16}
          step={1}
          value={settings.scrambleWidth}
          onChange={(event) => onChange({ ...settings, scrambleWidth: Number(event.target.value) })}
        />
      </label>
      <label className="control control-span">
        <span className="control-label">
          Glow <span className="control-value">{Math.round(settings.glow * 100)}%</span>
        </span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={settings.glow}
          onChange={(event) => onChange({ ...settings, glow: Number(event.target.value) })}
        />
      </label>
      <div className="control control-span">
        <label className="control-label" htmlFor="charset">
          Character set
        </label>
        <input
          id="charset"
          className="charset"
          value={settings.charset}
          spellCheck={false}
          autoCapitalize="off"
          onChange={(event) => onChange({ ...settings, charset: event.target.value })}
        />
        <div className="presets">
          {PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="preset"
              aria-pressed={settings.charset === preset.value}
              onClick={() => onChange({ ...settings, charset: preset.value })}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>
      <div className="control-span replay-row">
        <p className="hint">Reduced motion plays the reply as plain text.</p>
        <button type="button" className="replay" onClick={onReplay}>
          Replay
        </button>
      </div>
    </section>
  );
}
