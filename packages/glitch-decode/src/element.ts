import { mount, type GlitchView, type MountOptions } from "./dom.ts";

const Base = (typeof HTMLElement === "undefined" ? class {} : HTMLElement) as typeof HTMLElement;

function numberOf(value: string | null): number | undefined {
  if (value === null || value === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * `<glitch-decode variant="chroma" text="Decoding…"></glitch-decode>`
 *
 * Light DOM, so the page's fonts and `styles.css` apply normally. Stream with
 * `.append("text")` and `.finish()`, and listen for the `settled` event.
 */
export class GlitchDecodeElement extends Base {
  static observedAttributes = [
    "text",
    "variant",
    "stream-complete",
    "animate",
    "char-interval-ms",
    "scramble-width",
    "charset",
    "color-scheme",
    "intensity",
    "seed",
    "glow",
    "placeholder",
    "transition",
  ];

  #view: GlitchView | null = null;

  #options(): MountOptions {
    const animate = this.getAttribute("animate");
    const transition = this.getAttribute("transition");
    return {
      variant: (this.getAttribute("variant") ?? undefined) as MountOptions["variant"],
      streamComplete: this.hasAttribute("stream-complete") ? true : undefined,
      animate: animate === null ? undefined : animate !== "false",
      charIntervalMs: numberOf(this.getAttribute("char-interval-ms")),
      scrambleWidth: numberOf(this.getAttribute("scramble-width")),
      charset: this.getAttribute("charset") ?? undefined,
      colorScheme: (this.getAttribute("color-scheme") ?? undefined) as MountOptions["colorScheme"],
      intensity: numberOf(this.getAttribute("intensity")),
      seed: numberOf(this.getAttribute("seed")),
      glow: numberOf(this.getAttribute("glow")),
      placeholder: this.getAttribute("placeholder") ?? undefined,
      transition: transition === "morph" || transition === "reveal" ? transition : undefined,
    };
  }

  connectedCallback(): void {
    if (this.#view) return;
    const text = this.getAttribute("text");
    this.#view = mount(this, {
      ...this.#options(),
      // Text in an attribute is whole unless the page says it is still streaming.
      streamComplete: this.hasAttribute("stream-complete") || (text !== null && !this.hasAttribute("streaming")) || undefined,
      text: text ?? "",
      onSettled: () => this.dispatchEvent(new CustomEvent("settled")),
      onExited: () => this.dispatchEvent(new CustomEvent("exited")),
      onProgress: (detail) => this.dispatchEvent(new CustomEvent("progress", { detail })),
    });
  }

  disconnectedCallback(): void {
    this.#view?.destroy();
    this.#view = null;
  }

  attributeChangedCallback(name: string, _before: string | null, after: string | null): void {
    if (!this.#view) return;
    if (name === "text") this.#view.setText(after ?? "");
    else this.#view.setOptions(this.#options());
  }

  /** Strings stream into the reply. Nodes are appended as usual. */
  override append(...nodes: Array<Node | string>): void {
    if (this.#view && nodes.every((node) => typeof node === "string")) this.#view.append(nodes.join(""));
    else super.append(...nodes);
  }

  finish(): void {
    this.#view?.finish();
  }

  skip(): void {
    this.#view?.skip();
  }

  replay(): void {
    this.#view?.replay();
  }
}

if (typeof customElements !== "undefined" && !customElements.get("glitch-decode")) {
  customElements.define("glitch-decode", GlitchDecodeElement);
}
