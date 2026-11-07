// @vitest-environment jsdom
import assert from "node:assert/strict";
import { afterEach, test, vi } from "vitest";
import { mount } from "./dom.ts";
import "./element.ts";

afterEach(() => document.body.replaceChildren());

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("mount streams into an element with no framework", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const onSettled = vi.fn();
  const view = mount(host, { variant: "classic", charIntervalMs: 4, onSettled });
  view.append("Hello ");
  view.append("there");
  view.finish();
  await wait(300);
  assert.equal(host.querySelector(".glitch-layer")?.textContent, "Hello there");
  assert.equal(host.dataset.settled, "true");
  assert.equal(onSettled.mock.calls.length, 1);
  view.destroy();
  assert.equal(host.childNodes.length, 0);
});

test("finished text shows at once, with one copy exposed", () => {
  const host = document.createElement("p");
  document.body.append(host);
  mount(host, { text: "Done.", animate: false });
  assert.equal(host.querySelector(".glitch-layer")?.textContent, "Done.");
  assert.equal(host.querySelector(".glitch-sr")?.textContent, "");
  assert.equal(host.querySelector(".glitch-flow")?.getAttribute("aria-hidden"), null);
});

test("<glitch-decode> plays its text attribute and fires settled", async () => {
  const element = document.createElement("glitch-decode");
  element.setAttribute("text", "Decoding");
  element.setAttribute("variant", "classic");
  element.setAttribute("char-interval-ms", "4");
  const settled = new Promise((resolve) => element.addEventListener("settled", resolve));
  document.body.append(element);
  await settled;
  assert.equal(element.querySelector(".glitch-layer")?.textContent, "Decoding");
});

test("<glitch-decode> streams through append and finish", async () => {
  const element = document.createElement("glitch-decode") as HTMLElement & { finish(): void };
  element.setAttribute("variant", "classic");
  element.setAttribute("char-interval-ms", "4");
  document.body.append(element);
  const settled = new Promise((resolve) => element.addEventListener("settled", resolve));
  element.append("One ");
  element.append("two");
  element.finish();
  await settled;
  assert.equal(element.querySelector(".glitch-layer")?.textContent, "One two");
});
