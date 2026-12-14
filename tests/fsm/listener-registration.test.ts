import { getEventListeners } from "node:events";
import { expect, it, vi } from "vitest";
import { createMachine } from "../../src/index.js";

function runtime() {
  return createMachine({ id: "listener", initial: "a", states: { a: { on: { GO: "a" } } } }, {});
}

it("skips a transition listener when its signal aborts during registration", () => {
  const rt = runtime();
  const controller = new AbortController();
  const listener = vi.fn();
  rt.onTransition(listener, {
    signal: controller.signal,
    get once() {
      controller.abort();
      return false;
    },
  });
  rt.send({ type: "GO" });
  expect(listener).not.toHaveBeenCalled();
  expect(getEventListeners(controller.signal, "abort")).toHaveLength(0);
});

it("detaches the external abort listener if its registration disposes the runtime", () => {
  const rt = runtime();
  const { signal } = new AbortController();
  const add = signal.addEventListener.bind(signal);
  vi.spyOn(signal, "addEventListener").mockImplementation((...args) => {
    add(...args);
    rt.dispose();
  });
  rt.on("error", vi.fn(), { signal });
  expect(getEventListeners(signal, "abort")).toHaveLength(0);
});

it("keeps an existing listener when a second registration aborts during attachment", () => {
  const rt = runtime();
  const listener = vi.fn();
  rt.onTransition(listener);
  const controller = new AbortController();
  const { signal } = controller;
  const add = signal.addEventListener.bind(signal);
  vi.spyOn(signal, "addEventListener").mockImplementation((...args) => {
    add(...args);
    controller.abort();
  });
  const off = rt.onTransition(listener, { signal });
  off();
  rt.send({ type: "GO" });
  expect(listener).toHaveBeenCalledTimes(1);
});
