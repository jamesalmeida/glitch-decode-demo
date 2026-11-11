import { Profiler, useState } from "react";
import { createRoot } from "react-dom/client";
import { GlitchDecodeText, type GlitchDecodeTextProps } from "glitch-decode";
import { GlitchMarkdown, type GlitchMarkdownProps } from "glitch-decode/markdown";
import "glitch-decode/styles.css";

/** Counters and mount helpers the specs drive through `page.evaluate`. */
export type HarnessStats = { commits: number; settled: number; frames: number };

declare global {
  interface Window {
    stats: HarnessStats;
    mount: (list: GlitchDecodeTextProps[]) => void;
    setProps: (patch: Partial<GlitchDecodeTextProps>, index?: number) => void;
    mountMarkdown: (props: GlitchMarkdownProps) => void;
    setMarkdown: (patch: Partial<GlitchMarkdownProps>) => void;
  }
}

window.stats = { commits: 0, settled: 0, frames: 0 };

const nativeFrame = window.requestAnimationFrame.bind(window);
window.requestAnimationFrame = (callback) => {
  window.stats.frames += 1;
  return nativeFrame(callback);
};

const setters: Array<(update: (props: GlitchDecodeTextProps) => GlitchDecodeTextProps) => void> = [];

function Host({ initial, index }: { initial: GlitchDecodeTextProps; index: number }) {
  const [props, setProps] = useState(initial);
  setters[index] = setProps;
  return (
    <Profiler id="reply" onRender={() => (window.stats.commits += 1)}>
      <GlitchDecodeText {...props} onSettled={() => (window.stats.settled += 1)} />
    </Profiler>
  );
}

window.mount = (list) => {
  const root = document.getElementById("root");
  if (!root) throw new Error("Root element missing");
  createRoot(root).render(list.map((props, index) => <Host key={index} index={index} initial={props} />));
};

window.setProps = (patch, index = 0) => setters[index]?.((props) => ({ ...props, ...patch }));

let setMarkdownProps: (update: (props: GlitchMarkdownProps) => GlitchMarkdownProps) => void = () => {};

function MarkdownHost({ initial }: { initial: GlitchMarkdownProps }) {
  const [props, setProps] = useState(initial);
  setMarkdownProps = setProps;
  return (
    <Profiler id="markdown" onRender={() => (window.stats.commits += 1)}>
      <GlitchMarkdown {...props} onSettled={() => (window.stats.settled += 1)} />
    </Profiler>
  );
}

window.mountMarkdown = (props) => {
  const root = document.getElementById("root");
  if (!root) throw new Error("Root element missing");
  createRoot(root).render(<MarkdownHost initial={props} />);
};

window.setMarkdown = (patch) => setMarkdownProps((props) => ({ ...props, ...patch }));
