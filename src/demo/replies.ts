export type DemoSource = {
  emoji: string;
  domain: string;
  color: string;
};

export type DemoReply = {
  text: string;
  /** Render with `GlitchMarkdown`. */
  markdown?: boolean;
  followUps: [string, string];
  sources: DemoSource[];
};

export const COFFEE_PROMPT = "Which coffee should lead the autumn menu?";

const COFFEE: DemoReply[] = [
  {
    text: "Washed Ethiopian is your fastest riser. Repeat orders are up 31% since August, and it costs 12% less than the blend. {{☕|roastlog.co|#1f8f4e}}\n\nNatural-process lots are climbing too, but green supply stays tight until March. {{🔷|greenbulletin.io|#3b6fe0}} Keep those as a limited run.",
    followUps: ["Which lots hold up best as espresso", "Compare washed and natural margins"],
    sources: [
      { emoji: "☕", domain: "roastlog.co", color: "#1f8f4e" },
      { emoji: "🔷", domain: "greenbulletin.io", color: "#3b6fe0" },
      { emoji: "🔥", domain: "cupping.lab", color: "#e07a3d" },
      { emoji: "🍂", domain: "harvestnote.co", color: "#c9a227" },
      { emoji: "📋", domain: "barlog.app", color: "#8d8d8d" },
    ],
  },
  {
    text: "Lead with the washed Yirgacheffe. The cup is brighter, and ticket times stay short when the bar is slammed. {{☕|roastlog.co|#1f8f4e}}\n\nKeep the natural Sidama as a weekend pour, when people want fruit and a longer finish. {{🫐|greenbulletin.io|#3b6fe0}} Don't make it the house default.",
    followUps: ["Price a three-lot flight", "What if we only pull one espresso"],
  sources: [
      { emoji: "☕", domain: "roastlog.co", color: "#1f8f4e" },
      { emoji: "🫐", domain: "greenbulletin.io", color: "#3b6fe0" },
      { emoji: "🔥", domain: "cupping.lab", color: "#e07a3d" },
    ],
  },
];

const READING: DemoReply[] = [
  {
    text: "Start with a short, mean book you can finish before the week argues back. Momentum matters more than a perfect shelf. {{📚|marginalia.press|#d4a017}}\n\nSave the long one for the evenings you already protect. A chapter you actually read beats a stack you admire.",
    followUps: ["Give me something under 200 pages", "What pairs with rainy weather"],
    sources: [
      { emoji: "📚", domain: "marginalia.press", color: "#d4a017" },
      { emoji: "✎", domain: "nightstand.note", color: "#7d8cff" },
    ],
  },
];

const CODE: DemoReply[] = [
  {
    text: "The jump is usually the scramble glyphs changing width under the caret. Lock the layout to the real characters, and paint the noise on top. {{⚛|react.dev|#61dafb}}\n\nMeasure once per reveal, then re-roll only the glyphs. If the line still shifts, kerning across the span boundary is the next place to look.",
    followUps: ["Show me the reduced-motion path", "How do source chips stay inline"],
    sources: [
      { emoji: "⚛", domain: "react.dev", color: "#149eca" },
      { emoji: "✎", domain: "drafts.local", color: "#c9a227" },
    ],
  },
];

const TRIP: DemoReply[] = [
  {
    text: "Walk the river in the morning, before the squares fill in. The second neighborhood over is quieter and the coffee is better. {{🚇|slowroutes.io|#3b6fe0}}\n\nLeave one afternoon empty. The best part of a short trip is the hour you didn't schedule. {{🌤|fieldnotes.example|#1f8f4e}}",
    followUps: ["Build a one-day walking loop", "Where should I eat without a booking"],
    sources: [
      { emoji: "🚇", domain: "slowroutes.io", color: "#3b6fe0" },
      { emoji: "🌤", domain: "fieldnotes.example", color: "#1f8f4e" },
      { emoji: "🗺", domain: "paper.city", color: "#e07a3d" },
    ],
  },
];

const WEATHER: DemoReply[] = [
  {
    text: "Take the lighter coat and a layer you can stuff in a bag. The morning is the cold part; the afternoon breaks it. {{🌧|barometer.example|#7d8cff}}\n\nShoes matter more than the shell. Wet pavement will outlast the rain by an hour.",
    followUps: ["What about the evening", "Pack this for a train day"],
    sources: [{ emoji: "🌧", domain: "barometer.example", color: "#7d8cff" }],
  },
];

function snippet(prompt: string): string {
  const clean = prompt.replace(/[{}]/g, "").replace(/\s+/g, " ").trim();
  if (clean.length <= 72) return clean;
  return `${clean.slice(0, 70)}…`;
}

function fallbacks(prompt: string): DemoReply[] {
  const topic = snippet(prompt);
  return [
    {
      text: `Start with the part of "${topic}" you can check today. The rest is still a guess, and a guess can wear a confident voice. {{✦|fieldnotes.example|#6d6d6d}}\n\nWrite the one sentence you would still believe on Friday. If it survives that, it can lead.`,
      followUps: ["Turn that into a checklist", "What should I ignore first"],
      sources: [
        { emoji: "✦", domain: "fieldnotes.example", color: "#6d6d6d" },
        { emoji: "✎", domain: "drafts.local", color: "#c9a227" },
      ],
    },
    {
      text: `Treat "${topic}" as two questions: what changes the outcome, and what only changes the mood. Answer the first one.\n\nThen stop. A short answer you trust is more useful than a long one you have to reread.`,
      followUps: ["Say that in three bullets", "What would change your mind"],
      sources: [],
    },
    {
      text: `If you only get one move on "${topic}", make it the reversible one. You can get braver after you see the result. {{◎|sandbox.example|#3b6fe0}}\n\nName the constraint out loud, then pick. Most of the fog is two options pretending to be ten.`,
      followUps: ["Give me the reversible move", "What constraint am I missing"],
      sources: [{ emoji: "◎", domain: "sandbox.example", color: "#3b6fe0" }],
    },
  ];
}

export const STRESS_PROMPT = "Stress test the decoder";

const STRESS: DemoReply[] = [
  {
    text:
      "Emoji stay whole 🎉 even a family 👨‍👩‍👧 or a flag 🇵🇹, and skin tones land with their hand 👍🏽. {{🧪|stress.example|#7a5af8|https://example.com}}\n\n" +
      "Template syntax stays literal, so {{ name|upper }} in Jinja and {{ price | currency }} in Vue are not chips.\n\n" +
      "This last paragraph runs long on purpose. Pick the Raw tokens profile and it arrives a few characters at a time, cut wherever the split happens to fall, which is what a real model does and what a simulated stream usually hides. Then try Fast model, and watch the reveal hold its pace until the backlog gets long enough to be worth catching up on. Select some of the finished text while it streams, and notice that the selection stays put.",
    followUps: ["Run it again with raw tokens", "What about a stalled stream"],
    sources: [{ emoji: "🧪", domain: "stress.example", color: "#7a5af8" }],
  },
];

export const MARKDOWN_PROMPT = "Show me a Markdown reply";

const MARKDOWN: DemoReply[] = [
  {
    markdown: true,
    text:
      "## Three ways to brew\n\nA **pour-over** is the clearest cup, and a *French press* is the heaviest. See the [ratios](https://example.com).\n\n" +
      "- Grind fresh\n- Rinse the filter\n- Stop at `1:16`\n\n" +
      "| Method | Ratio | Time |\n| --- | --- | --- |\n| Pour-over | 1:16 | 3 min |\n| Press | 1:15 | 4 min |\n\n" +
      "```js\nconst dose = water / 16;\n```\n\n> Code blocks reveal plainly, so they stay readable.",
    followUps: ["Show me a Markdown reply", "Stress test the decoder"],
    sources: [],
  },
];

const CATALOG: { test: (prompt: string) => boolean; replies: DemoReply[] }[] = [
  { test: (prompt) => /markdown/i.test(prompt), replies: MARKDOWN },
  { test: (prompt) => /stress|raw tokens|stalled stream/i.test(prompt), replies: STRESS },
  { test: (prompt) => /coffee|autumn|roast|ethiopian|menu/i.test(prompt), replies: COFFEE },
  { test: (prompt) => /book|novel|read|library/i.test(prompt), replies: READING },
  { test: (prompt) => /react|bug|typescript|glitch|jank|layout|component/i.test(prompt), replies: CODE },
  { test: (prompt) => /trip|travel|lisbon|train|city|weekend away/i.test(prompt), replies: TRIP },
  { test: (prompt) => /rain|weather|jacket|cold|forecast/i.test(prompt), replies: WEATHER },
];

export function pickReply(prompt: string, variant: number): DemoReply {
  const found = CATALOG.find((entry) => entry.test(prompt));
  const pool = found ? found.replies : fallbacks(prompt);
  const index = ((variant % pool.length) + pool.length) % pool.length;
  return pool[index] ?? pool[0]!;
}

export const SAMPLE_PROMPTS = [
  COFFEE_PROMPT,
  "What should I read on a rainy Sunday?",
  "Why does this React list jump around?",
  "Plan a slow weekend in Lisbon",
  STRESS_PROMPT,
  MARKDOWN_PROMPT,
];
