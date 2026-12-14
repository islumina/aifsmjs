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

  it("detaches the abort listener when clearTimeout throws", () => {
    const signal = new AbortController().signal;
    const failure = new Error("timer cancellation failed");
    const clearTimeout = vi.fn(() => {
      throw failure;
    });
    const handle = schedule(10, vi.fn(), { signal, setTimeout: () => 1, clearTimeout });

    expect(() => handle.cancel()).toThrow(failure);
    expect(getEventListeners(signal, "abort")).toHaveLength(0);
    handle.cancel();
    expect(clearTimeout).toHaveBeenCalledTimes(1);
  });

  it("returns a cancelled handle when clearing after a setup-time abort throws", () => {
    const controller = new AbortController();
    const clearTimeout = vi.fn(() => {
      throw new Error("host could not clear timer");
    });
    const fn = vi.fn();
    let fire: (() => void) | undefined;
    const handle = schedule(10, fn, {
      signal: controller.signal,
      setTimeout(callback) {
        fire = callback;
        controller.abort();
        return 1;
      },
      clearTimeout,
    });

    handle.cancel();
    fire?.();
    expect(fn).not.toHaveBeenCalled();
    expect(clearTimeout).toHaveBeenCalledExactlyOnceWith(1);
  });

  it("preserves the setup error when detaching the listener also throws", () => {
    const signal = new AbortController().signal;
    const failure = new RangeError("set failed");
    const detach = vi.spyOn(signal, "removeEventListener").mockImplementation(() => {
      throw new TypeError("detach failed");
    });

    expect(() =>
      schedule(10, vi.fn(), {
        signal,
        setTimeout() {
          throw failure;
        },
      }),
    ).toThrow(failure);
    expect(detach).toHaveBeenCalledOnce();
  });

  it("preserves the clear error when detaching the listener also throws", () => {
    const signal = new AbortController().signal;
    const failure = new RangeError("clear failed");
    const detach = vi.spyOn(signal, "removeEventListener").mockImplementation(() => {
      throw new TypeError("detach failed");
    });
    const handle = schedule(10, vi.fn(), {
      signal,
      setTimeout: () => 1,
      clearTimeout() {
        throw failure;
      },
    });

    expect(() => handle.cancel()).toThrow(failure);
    expect(detach).toHaveBeenCalledOnce();
  });

  it("retains a detach error after a successful clear", () => {
    const signal = new AbortController().signal;
    const failure = new TypeError("detach failed");
    vi.spyOn(signal, "removeEventListener").mockImplementation(() => {
      throw failure;
    });
    const handle = schedule(10, vi.fn(), { signal, setTimeout: () => 1, clearTimeout: vi.fn() });

    expect(() => handle.cancel()).toThrow(failure);
  });

  it("clears the returned handle when the signal aborts inside setTimeout", () => {
    const controller = new AbortController();
    const token = Symbol("timer");
    const clearTimeout = vi.fn();
    const fn = vi.fn();
    let fire: (() => void) | undefined;
    const handle = schedule(10, fn, {
      signal: controller.signal,
      setTimeout(callback) {
        fire = callback;
        controller.abort();
        return token;
      },
      clearTimeout,
    });

    expect(clearTimeout).toHaveBeenCalledExactlyOnceWith(token);
    fire?.();
    handle.cancel();
    expect(fn).not.toHaveBeenCalled();
    expect(clearTimeout).toHaveBeenCalledTimes(1);
  });
});

it("does not track a timer aborted before setTimeout returns", () => {
  const scheduler = createScheduler();
  const controller = new AbortController();
  scheduler.after(0, vi.fn(), {
    signal: controller.signal,
    setTimeout() {
      controller.abort();
      return 0;
    },
    clearTimeout: vi.fn(),
  });

  expect(scheduler.size).toBe(0);
});

it("does not track or deliver a timer that aborts then fires during scheduler setup", () => {
  const scheduler = createScheduler();
  const controller = new AbortController();
  const fn = vi.fn();
  scheduler.after(0, fn, {
    signal: controller.signal,
    setTimeout(callback) {
      controller.abort();
      callback();
      return 0;
    },
  });

  expect(scheduler.size).toBe(0);
  expect(fn).not.toHaveBeenCalled();
});

it("retires only the failed timer when clearTimeout interrupts cancelAll", () => {
  const scheduler = createScheduler();
  const failure = new Error("timer cancellation failed");
  const clearNext = vi.fn();
  scheduler.after(10, vi.fn(), {
    setTimeout: () => 1,
    clearTimeout() {
      throw failure;
    },
  });
  scheduler.after(20, vi.fn(), { setTimeout: () => 2, clearTimeout: clearNext });

  expect(() => scheduler.cancelAll()).toThrow(failure);
  expect(scheduler.size).toBe(1);
  expect(clearNext).not.toHaveBeenCalled();
  scheduler.cancelAll();
  expect(clearNext).toHaveBeenCalledExactlyOnceWith(2);
  expect(scheduler.size).toBe(0);
});
