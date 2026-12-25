import { describe, expect, it, vi } from "vitest";
import { step } from "../../src/fsm/lifecycle.js";
import { createRuntime } from "../../src/fsm/runtime.js";
import { logger, persist, type RecordedEntry, recorder } from "../../src/inspect/index.js";
import {
  type Ctx,
  type Evt,
  makeImpl,
  type States,
  trafficLight,
} from "../fixtures/traffic-light.js";

describe("logger", () => {
  it("logs only when changed", () => {
    const out = vi.fn();
    const runtime = createRuntime(trafficLight, makeImpl(), {
      middleware: [logger<Ctx, Evt, States>(out)],
    });
    runtime.send({ type: "NEXT" }); // changed
    runtime.send({ type: "GHOST" as unknown as "NEXT" }); // no-op
    expect(out).toHaveBeenCalledTimes(1);
    expect(out.mock.calls[0]?.[0]).toContain("red → green");
  });
});

describe("persist", () => {
  it("writes JSON to storage on each change", () => {
    const writes: Record<string, string> = {};
    const storage = {
      setItem: (k: string, v: string) => {
        writes[k] = v;
      },
    };
    const runtime = createRuntime(trafficLight, makeImpl(), {
      middleware: [persist<Ctx, Evt, States>({ key: "k", storage })],
    });
    runtime.send({ type: "NEXT" });
    expect(writes.k).toContain('"value":"green"');
  });

  it("continues from a persisted JSON snapshot with step", () => {
    let saved = "";
    const storage = {
      setItem(_key: string, value: string) {
        saved = value;
      },
    };
    const impl = makeImpl();
    const runtime = createRuntime(trafficLight, impl, {
      middleware: [persist({ key: "light", storage })],
    });
    runtime.send({ type: "NEXT" });
    runtime.dispose();

    const restored = JSON.parse(saved);
    expect(restored).toStrictEqual({
      value: "green",
      status: "active",
      context: { ticks: 1, emergency: false },
    });
    const { snapshot } = step(trafficLight, restored, { type: "NEXT" }, impl);
    expect(snapshot.value).toBe("yellow");
    expect(snapshot.context.ticks).toBe(2);
  });
});

describe("recorder", () => {
  it("distinguishes sends, explicit resets and default resets", () => {
    const sink: RecordedEntry<Ctx, Evt, States>[] = [];
    const runtime = createRuntime(trafficLight, makeImpl(), { middleware: [recorder(sink)] });
    const event: Evt = { type: "NEXT" };
    runtime.send(event);
    runtime.reset(event);
    runtime.reset();
    expect(sink.map((entry) => entry.kind)).toEqual(["send", "reset", "reset"]);
    expect(sink[1]?.event).toEqual(event);
  });

  it("keeps a frozen event copy when the caller edits the original", () => {
    const sink: RecordedEntry<Ctx, Evt, States>[] = [];
    const runtime = createRuntime(trafficLight, makeImpl(), { middleware: [recorder(sink)] });
    const event = { type: "NEXT" as const, label: "before", payload: { count: 1 } };
    runtime.send(event);
    event.label = "after";
    expect(sink[0]?.event).toMatchObject({ type: "NEXT", label: "before" });
    expect(Object.isFrozen(sink[0]?.event)).toBe(true);
    expect(Object.isFrozen(event.payload)).toBe(false);
  });

  it("captures every step", () => {
    const sink: RecordedEntry<Ctx, Evt, States>[] = [];
    const runtime = createRuntime(trafficLight, makeImpl(), {
      middleware: [recorder<Ctx, Evt, States>(sink)],
    });
    runtime.send({ type: "NEXT" });
    runtime.send({ type: "EMERGENCY" });
    expect(sink).toHaveLength(2);
    expect(sink[0]?.next.value).toBe("green");
    expect(sink[1]?.next.value).toBe("halt");
  });
});

// ---------------------------------------------------------------------------
// FSM-T-02 — characterise the middleware edges: silent next() skip, and
// re-entrant send() recorder ordering (fixed in 0.6.0 by the run-to-completion
// mailbox, aifsmjs-3). A future change here is a deliberate behaviour change
// that must update these assertions.
// ---------------------------------------------------------------------------

describe("middleware contract edges — characterisation (FSM-T-02 / FSM-B-04)", () => {
  it("a middleware that skips next() silently drops later observers", () => {
    const sink: RecordedEntry<Ctx, Evt, States>[] = [];
    const reached: string[] = [];
    const runtime = createRuntime(trafficLight, makeImpl(), {
      middleware: [
        // First middleware never calls next() — the chain underruns.
        () => {
          reached.push("first");
        },
        (_mw, next) => {
          reached.push("second");
          next();
        },
        recorder<Ctx, Evt, States>(sink),
      ],
    });
    runtime.send({ type: "NEXT" }); // state still advances (commit precedes mw)

    // Current behaviour: the skipped next() drops the second middleware and the
    // recorder entirely — no throw, no warning. The state transition itself is
    // unaffected (snapshot committed before the pipeline runs).
    expect(reached).toEqual(["first"]);
    expect(sink).toHaveLength(0);
    expect(runtime.getSnapshot().value).toBe("green");
  });

  it("re-entrant send() from middleware is queued, so the recorder lists application order [outer, inner]", () => {
    const sink: RecordedEntry<Ctx, Evt, States>[] = [];
    let reentered = false;
    // Holder lets the middleware closure reach the runtime (assigned just
    // below) without a forward-declared `let runtime`. The closure only runs
    // during send(), after construction completes.
    const holder: { rt?: ReturnType<typeof createRuntime<Ctx, Evt, States>> } = {};
    const runtime = createRuntime(trafficLight, makeImpl(), {
      middleware: [
        (mw, next) => {
          // On the outer red->green event, re-entrantly send before delegating
          // to the rest of the chain (recorder). Since 0.6.0 the inner event
          // is queued and runs its full pipeline only after the outer one.
          if (mw.event.type === "NEXT" && mw.prev.value === "red" && !reentered) {
            reentered = true;
            holder.rt?.send({ type: "NEXT" }); // green -> yellow (inner)
          }
          next();
        },
        recorder<Ctx, Evt, States>(sink),
      ],
    });
    holder.rt = runtime;

    runtime.send({ type: "NEXT" }); // outer: red -> green

    // 0.5.x recorded [inner, outer] (the inner pipeline completed first), so
    // a replay() of the log diverged from the real application order.
    expect(sink.map((e) => `${e.prev.value}->${e.next.value}`)).toEqual([
      "red->green",
      "green->yellow",
    ]);
    expect(runtime.getSnapshot().value).toBe("yellow");
  });
});

describe("read-only invariant", () => {
  it("middleware cannot mutate the next snapshot (frozen)", () => {
    const runtime = createRuntime(trafficLight, makeImpl(), {
      middleware: [
        (mw, next) => {
          expect(() => {
            // biome-ignore lint/suspicious/noExplicitAny: probing freeze
            (mw.next.context as any).ticks = 9999;
          }).toThrow();
          next();
        },
      ],
    });
    runtime.send({ type: "NEXT" });
    expect(runtime.getSnapshot().context.ticks).toBe(1);
  });
});
