import { expect, it } from "vitest";
import { defineMachine } from "../../src/fsm/definition.js";
import { step } from "../../src/fsm/lifecycle.js";
import { createRuntime } from "../../src/fsm/runtime.js";

it("takes the transition listener snapshot after subscribers, even on the first send", () => {
  const def = defineMachine<Record<string, never>, { type: string }, "a">({
    id: "dispatch",
    initial: "a",
    states: { a: { on: { GO: "a" } } },
  });
  const rt = createRuntime(def, {});
  const first = { type: "GO" };
  const nested = { type: "GO" };
  const seen: unknown[] = [];
  const off = rt.subscribe((snapshot) => {
    off();
    expect(rt.send(nested)).toBe(snapshot);
    rt.onTransition(({ event, next, effects }) => {
      expect(next).toBe(rt.getSnapshot());
      expect(Object.isFrozen(effects)).toBe(true);
      seen.push(event, effects);
    });
  });
  rt.send(first);
  expect(seen).toHaveLength(4);
  expect(seen[0]).toBe(first);
  expect(seen[2]).toBe(nested);
  expect(seen[1]).not.toBe(seen[3]);
});

it("commits a rejected guard before draining its nested send and retains no-op effects identity", () => {
  const def = defineMachine<Record<string, never>, { type: string }, "a">({
    id: "guard",
    initial: "a",
    states: { a: { on: { NO: { guard: "deny", target: "a" }, GO: "a" } } },
  });
  const seen: unknown[] = [];
  const rt = createRuntime(
    def,
    {
      guards: {
        deny: () => {
          rt.send({ type: "GO" });
          return false;
        },
      },
    },
    {
      middleware: [
        (ctx, next) => {
          seen.push(ctx.event.type, ctx.next, ctx.effects);
          next();
        },
      ],
    },
  );
  const initial = rt.getSnapshot();
  const noop = step(def, initial, { type: "UNKNOWN" }, {});
  rt.send({ type: "NO" });
  expect(seen[0]).toBe("NO");
  expect(seen[1]).toBe(initial);
  expect(seen[2]).toBe(noop.effects);
  expect(seen[3]).toBe("GO");
  expect(seen[4]).toBe(rt.getSnapshot());
  expect(seen[5]).not.toBe(noop.effects);
});

it("tries every rejected candidate in order without committing a new snapshot", () => {
  const calls: string[] = [];
  const rt = createRuntime(
    defineMachine({
      id: "fallthrough",
      initial: "a",
      states: { a: { on: { GO: [{ guard: "first" }, { guard: "last" }] } } },
    }),
    {
      guards: {
        first: () => {
          calls.push("first");
          return false;
        },
        last: () => {
          calls.push("last");
          return false;
        },
      },
    },
  );
  const before = rt.getSnapshot();
  expect(rt.send({ type: "GO" })).toBe(before);
  expect(calls).toEqual(["first", "last"]);
});
