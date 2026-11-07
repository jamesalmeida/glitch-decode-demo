import { DECODE_STYLES, DECODE_STYLE_ORDER, DEFAULT_STYLE, type DecodeStyleId } from "glitch-decode";

export const STREAM_PROFILES = [
  { id: "natural", label: "Natural", hint: "Uneven chunks at reading speed." },
  { id: "fast", label: "Fast model", hint: "Hundreds of characters a second, in bursts." },
  { id: "raw", label: "Raw tokens", hint: "Splits anywhere, even inside chips and emoji." },
  { id: "stall", label: "Stall", hint: "Pauses for three seconds halfway." },
  { id: "error", label: "Error", hint: "Stops partway, and still settles." },
] as const;

export type StreamProfile = (typeof STREAM_PROFILES)[number]["id"];

export type DecodeSettings = {
  style: DecodeStyleId;
  speed: number;
  scrambleWidth: number;
  glow: number;
  charset: string;
  lines: boolean;
  splitGlitch: boolean;
  intensity: number;
  profile: StreamProfile;
  light: boolean;
  thinking: boolean;
  reducedMotion: boolean;
};

export function settingsFor(style: DecodeStyleId): DecodeSettings {
  const preset = DECODE_STYLES[style];
  return {
    style,
    speed: 1,
    scrambleWidth: preset.scrambleWidth,
    glow: preset.glow,
    charset: preset.charset,
    lines: preset.lines,
    splitGlitch: preset.splitGlitch,
    intensity: 1,
    profile: "natural",
    light: false,
    thinking: false,
    reducedMotion: false,
  };
}

function numberParam(params: URLSearchParams, key: string, fallback: number, min: number, max: number): number {
  const raw = params.get(key);
  if (raw === null) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function flagParam(params: URLSearchParams, key: string, fallback: boolean): boolean {
  const raw = params.get(key);
  return raw === null ? fallback : raw === "1";
}

/** Settings from a shared link. Anything missing or invalid keeps its default. */
export function readSettings(search: string): DecodeSettings {
  const params = new URLSearchParams(search);
  const variant = params.get("variant");
  const style = DECODE_STYLE_ORDER.find((id) => id === variant) ?? DEFAULT_STYLE;
  const base = settingsFor(style);
  const profile = STREAM_PROFILES.find((item) => item.id === params.get("stream"));
  return {
    style,
    speed: numberParam(params, "speed", base.speed, 0.5, 2.2),
    scrambleWidth: numberParam(params, "width", base.scrambleWidth, 3, 32),
    glow: numberParam(params, "glow", base.glow, 0, 1),
    charset: params.get("charset") || base.charset,
    lines: flagParam(params, "lines", base.lines),
    splitGlitch: flagParam(params, "split", base.splitGlitch),
    intensity: numberParam(params, "intensity", base.intensity, 0, 1),
    profile: profile?.id ?? base.profile,
    light: flagParam(params, "light", base.light),
    thinking: flagParam(params, "thinking", base.thinking),
    reducedMotion: flagParam(params, "reduced", base.reducedMotion),
  };
}

/** A query string with only what differs from the defaults. */
export function writeSettings(settings: DecodeSettings): string {
  const base = settingsFor(settings.style);
  const params = new URLSearchParams();
  if (settings.style !== DEFAULT_STYLE) params.set("variant", settings.style);
  const numbers: Array<[string, number, number]> = [
    ["speed", settings.speed, base.speed],
    ["width", settings.scrambleWidth, base.scrambleWidth],
    ["glow", settings.glow, base.glow],
    ["intensity", settings.intensity, base.intensity],
  ];
  for (const [key, value, fallback] of numbers) {
    if (value !== fallback) params.set(key, String(value));
  }
  if (settings.charset !== base.charset) params.set("charset", settings.charset);
  if (settings.profile !== base.profile) params.set("stream", settings.profile);
  const flags: Array<[string, boolean, boolean]> = [
    ["lines", settings.lines, base.lines],
    ["split", settings.splitGlitch, base.splitGlitch],
    ["light", settings.light, base.light],
    ["thinking", settings.thinking, base.thinking],
    ["reduced", settings.reducedMotion, base.reducedMotion],
  ];
  for (const [key, value, fallback] of flags) {
    if (value !== fallback) params.set(key, value ? "1" : "0");
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** 1× is the speed the preset was tuned at. */
export function charIntervalFor(style: DecodeStyleId, speed: number): number {
  return Math.round(DECODE_STYLES[style].charIntervalMs / Math.max(0.25, speed));
}

/** The JSX for these settings, leaving out anything equal to the preset default. */
export function jsxFor(settings: DecodeSettings): string {
  const base = settingsFor(settings.style);
  const props = ["text={text}"];
  if (settings.style !== DEFAULT_STYLE) props.push(`variant="${settings.style}"`);
  if (settings.speed !== base.speed) props.push(`charIntervalMs={${charIntervalFor(settings.style, settings.speed)}}`);
  if (settings.scrambleWidth !== base.scrambleWidth) props.push(`scrambleWidth={${settings.scrambleWidth}}`);
  if (settings.glow !== base.glow) props.push(`glow={${settings.glow}}`);
  if (settings.charset !== base.charset) props.push(`charset={${JSON.stringify(settings.charset)}}`);
  if (settings.lines !== base.lines) props.push(`lines={${settings.lines}}`);
  if (settings.splitGlitch !== base.splitGlitch) props.push(`splitGlitch={${settings.splitGlitch}}`);
  if (settings.intensity !== base.intensity) props.push(`intensity={${settings.intensity}}`);
  if (settings.light) props.push('colorScheme="light"');
  if (settings.thinking) props.push('placeholder="Thinking"');
  if (settings.reducedMotion) props.push("reducedMotion");
  props.push("streamComplete={done}");
  const oneLine = `<GlitchDecodeText ${props.join(" ")} />`;
  if (oneLine.length <= 80) return oneLine;
  return `<GlitchDecodeText\n${props.map((prop) => `  ${prop}`).join("\n")}\n/>`;
}
