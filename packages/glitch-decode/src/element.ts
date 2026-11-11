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
    "streaming",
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
    "exiting",
  ];

  #view: GlitchView | null = null;
  /** What the reply had received when it was last mounted, or before it ever was. */
  #text = "";
  #finished = false;

  #options(): MountOptions {
    const animate = this.getAttribute("animate");
    const transition = this.getAttribute("transition");
    // Text in an attribute is whole unless the page says it is still streaming.
    const whole = this.hasAttribute("text") && !this.hasAttribute("streaming");
    return {
      variant: (this.getAttribute("variant") ?? undefined) as MountOptions["variant"],
      streamComplete: this.hasAttribute("stream-complete") || whole || undefined,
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
      exiting: this.hasAttribute("exiting"),
    };
  }

  connectedCallback(): void {
    if (this.#view) return;
    this.#view = mount(this, {
      ...this.#options(),
      text: this.getAttribute("text") ?? this.#text,
      animate: this.#finished && this.#text !== "" ? false : this.#options().animate,
      onSettled: () => this.dispatchEvent(new CustomEvent("settled")),
      onExited: () => this.dispatchEvent(new CustomEvent("exited")),
      onProgress: (detail) => this.dispatchEvent(new CustomEvent("progress", { detail })),
    });
    if (this.#finished) this.#view.finish();
  }

  disconnectedCallback(): void {
    // Moving a node disconnects and reconnects it in one step, and that must not lose the reply.
    queueMicrotask(() => {
      if (this.isConnected || !this.#view) return;
      this.#text = this.#view.decoder.getText();
      this.#finished = this.#view.decoder.getSnapshot().settled;
      this.#view.destroy();
      this.#view = null;
    });
  }

  attributeChangedCallback(name: string, _before: string | null, after: string | null): void {
    if (!this.#view) return;
    if (name === "text") this.#view.setText(after ?? "");
    else this.#view.setOptions(this.#options());
  }

  /** Strings stream into the reply. Nodes are appended as usual. */
  override append(...nodes: Array<Node | string>): void {
    if (!nodes.every((node) => typeof node === "string")) super.append(...nodes);
    else if (this.#view) this.#view.append(nodes.join(""));
    else this.#text += nodes.join("");
  }

  finish(): void {
    if (this.#view) this.#view.finish();
    else this.#finished = true;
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
