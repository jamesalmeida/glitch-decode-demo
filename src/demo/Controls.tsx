import { CHARSET_PRESETS } from "../glitch/charsets.ts";
import { DECODE_STYLE_ORDER, DECODE_STYLES, type DecodeStyleId } from "../glitch/styles.ts";
import { charIntervalFor } from "./useSimulatedStream.ts";

export type DecodeSettings = {
  style: DecodeStyleId;
  speed: number;
  scrambleWidth: number;
  glow: number;
  charset: string;
  lines: boolean;
  splitGlitch: boolean;
};

type ControlsProps = {
  settings: DecodeSettings;
  onChange: (settings: DecodeSettings) => void;
  onStyle: (style: DecodeStyleId) => void;
  onReplay: () => void;
};

export function Controls({ settings, onChange, onStyle, onReplay }: ControlsProps) {
  const ms = charIntervalFor(settings.speed);
  const mode = DECODE_STYLES[settings.style].mode;
  const charsetMatters = mode === "chroma" || mode === "bars" || mode === "glyphs";
  return (
    <section className={charsetMatters ? "controls" : "controls is-quiet"} aria-label="Effect controls">
      <div className="control control-span">
        <span className="control-label" id="style-label">
          Style
        </span>
        <div className="style-switch" role="group" aria-labelledby="style-label">
          {DECODE_STYLE_ORDER.map((id) => {
            const preset = DECODE_STYLES[id];
            return (
              <button
                key={preset.id}
                type="button"
                className="style-btn"
                aria-pressed={settings.style === preset.id}
                onClick={() => onStyle(preset.id)}
              >
                <span>{preset.label}</span>
                <span className="swatches" aria-hidden="true">
                  {preset.palette.map((color) => (
                    <span key={color} className="swatch" style={{ backgroundColor: color }} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="control control-span toggles" role="group" aria-label="Glitch options">
        <button
          type="button"
          className="toggle"
          aria-pressed={settings.lines}
          disabled={mode !== "bars"}
          onClick={() => onChange({ ...settings, lines: !settings.lines })}
        >
          Thin lines
        </button>
        <button
          type="button"
          className="toggle"
          aria-pressed={settings.splitGlitch}
          onClick={() => onChange({ ...settings, splitGlitch: !settings.splitGlitch })}
        >
          Split line
        </button>
      </div>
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
          max={32}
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
          disabled={!charsetMatters}
          onChange={(event) => onChange({ ...settings, charset: event.target.value })}
        />
        <div className="presets">
          {CHARSET_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="preset"
              aria-pressed={settings.charset === preset.value}
              disabled={!charsetMatters}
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
