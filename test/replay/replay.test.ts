import { describe, expect, it } from "vitest";
import { initialSnapshot } from "../../src/fsm/definition.js";
import { createRuntime } from "../../src/fsm/runtime.js";
import { RESET_EVENT_TYPE } from "../../src/fsm/types.js";
import { type RecordedEntry, recorder } from "../../src/inspect/index.js";
import { replay } from "../../src/replay/index.js";
import {
  type Ctx,
  type Evt,
  makeImpl,
  type States,
  trafficLight,
} from "../fixtures/traffic-light.js";

describe("replay", () => {
  it("empty event log returns initial snapshot", () => {
    const r = replay(initialSnapshot(trafficLight), [], trafficLight, makeImpl());
    expect(r.snapshot).toEqual(initialSnapshot(trafficLight));
  });

  it("folds events through step()", () => {
    const events: Evt[] = [{ type: "NEXT" }, { type: "NEXT" }];
    const r = replay(initialSnapshot(trafficLight), events, trafficLight, makeImpl());
    expect(r.snapshot.value).toBe("yellow");
    expect(r.snapshot.context.ticks).toBe(2);
  });

  it("rewinds to the definition without entry actions or reset effects", () => {
    const initial = initialSnapshot(trafficLight);
    const impl = makeImpl();
    const advanced = replay(initial, [{ type: "NEXT" }], trafficLight, impl).snapshot;
    const sent = replay(advanced, [{ type: "EMERGENCY" }], trafficLight, impl);
    const result = replay(
      advanced,
      [{ type: "EMERGENCY" }, { type: RESET_EVENT_TYPE }],
      trafficLight,
      impl,
    );
    expect(result.snapshot).toEqual(initial);
    expect(result.effects).toEqual(sent.effects);
  });

  it("replays a seeded sequence of sends and resets", () => {
    const log: RecordedEntry<Ctx, Evt, States>[] = [];
    const impl = makeImpl();
    const live = createRuntime(trafficLight, impl, { middleware: [recorder(log)] });
    let seed = 0x5eed;
    for (let batch = 0; batch < 32; batch++) {
      for (let i = 0; i < 32; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const event: Evt = { type: seed & 0x8000 ? "NEXT" : "EMERGENCY" };
        switch (seed >>> 29) {
          case 0:
            live.reset();
            break;
          case 1:
            live.reset(event);
            break;
          default:
            live.send(event);
        }
      }
      const events = log.map((entry) =>
        entry.kind === "reset" ? ({ type: RESET_EVENT_TYPE } as const) : entry.event,
      );
      expect(replay(initialSnapshot(trafficLight), events, trafficLight, impl).snapshot).toEqual(
        live.getSnapshot(),
      );
    }
  });

  it("collects effects across events", () => {
    const events: Evt[] = [{ type: "NEXT" }, { type: "EMERGENCY" }];
    const r = replay(initialSnapshot(trafficLight), events, trafficLight, makeImpl());
    expect(r.effects.some((e) => e.type === "trackTransition")).toBe(true);
    expect(r.effects.some((e) => e.type === "logEnter")).toBe(true);
  });

  it("matches createRuntime fold", () => {
    const events: Evt[] = [
      { type: "NEXT" },
      { type: "NEXT" },
      { type: "NEXT" },
      { type: "EMERGENCY" },
      { type: "RESET" },
    ];
    const runtime = createRuntime(trafficLight, makeImpl(), { dispatchEffects: false });
    for (const e of events) runtime.send(e);
    const live = runtime.getSnapshot();
    const replayed = replay(
      initialSnapshot(trafficLight),
      events,
      trafficLight,
      makeImpl(),
    ).snapshot;
    expect(replayed.value).toBe(live.value);
    expect(replayed.context).toEqual(live.context);
  });
});
