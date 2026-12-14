import { getEventListeners } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { after, createScheduler } from "../../src/timer/index.js";

describe.each([
  ["after", after],
  ["createScheduler().after", createScheduler().after],
] as const)("%s", (_name, schedule) => {
  it("detaches the abort listener when setTimeout throws", () => {
    const signal = new AbortController().signal;
    const failure = new Error("timer setup failed");
    const setTimeout = () => {
      throw failure;
    };

    expect(() => schedule(10, vi.fn(), { signal, setTimeout })).toThrow(failure);
    expect(getEventListeners(signal, "abort")).toHaveLength(0);
  });
});
