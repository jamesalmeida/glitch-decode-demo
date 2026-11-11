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

test("an attribute change does not undo a finished reply", async () => {
  const element = document.createElement("glitch-decode");
  element.setAttribute("text", "Hello");
  element.setAttribute("variant", "classic");
  element.setAttribute("char-interval-ms", "4");
  document.body.append(element);
  const settled = new Promise((resolve) => element.addEventListener("settled", resolve));
  element.setAttribute("seed", "1");
  await settled;
  element.setAttribute("glow", "0.5");
  await wait(20);
  assert.equal(element.dataset.settled, "true");
});

test("finish survives setOptions and a re-sent option", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const view = mount(host, { variant: "classic", charIntervalMs: 4, streamComplete: false });
  view.append("Hi");
  view.finish();
  await wait(150);
  view.setOptions({ glow: 0.5 });
  await wait(20);
  assert.equal(host.dataset.settled, "true");
  view.destroy();
});

test("moving the element keeps its reply", async () => {
  const element = document.createElement("glitch-decode") as HTMLElement & { finish(): void };
  element.setAttribute("variant", "classic");
  element.setAttribute("char-interval-ms", "4");
  document.body.append(element);
  element.append("Streamed text");
  element.finish();
  await wait(250);
  const box = document.createElement("div");
  document.body.append(box);
  box.append(element);
  await wait(20);
  assert.equal(element.querySelector(".glitch-layer")?.textContent, "Streamed text");
  assert.equal(element.dataset.settled, "true");
});

test("text appended before connecting is kept", async () => {
  const element = document.createElement("glitch-decode") as HTMLElement & { finish(): void };
  element.setAttribute("variant", "classic");
  element.setAttribute("char-interval-ms", "4");
  element.append("early");
  element.finish();
  document.body.append(element);
  await wait(250);
  assert.equal(element.querySelector(".glitch-layer")?.textContent, "early");
});

test("the exiting attribute dissolves it and fires exited", async () => {
  const element = document.createElement("glitch-decode");
  element.setAttribute("text", "Bye");
  element.setAttribute("animate", "false");
  document.body.append(element);
  const exited = new Promise((resolve) => element.addEventListener("exited", resolve));
  element.setAttribute("exiting", "");
  await exited;
  assert.equal(element.dataset.phase, "gone");
});

test("callbacks can use the view, and the last progress says settled", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const seen: boolean[] = [];
  const view = mount(host, {
    text: "Hi",
    variant: "classic",
    charIntervalMs: 4,
    streamComplete: true,
    onProgress: (progress) => {
      assert.ok(view);
      seen.push(progress.settled);
    },
  });
  await wait(200);
  assert.equal(seen.at(-1), true);
  view.destroy();
});
