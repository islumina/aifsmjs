import { expect, it } from "vitest";
import { createRuntime, initialSnapshot, setup } from "../../src/index.js";
import { type RecordedEntry, recorder } from "../../src/inspect/index.js";
import { replay } from "../../src/replay/index.js";

it("replays a native Event whose type is inherited", () => {
  type Ctx = Record<string, never>;
  const def = setup<Ctx, Event>().defineMachine({
    id: "native-event",
    initial: "idle",
    states: { idle: { on: { NEXT: "done" } }, done: { final: true } },
  });
  const log: RecordedEntry<Ctx, Event, "idle" | "done">[] = [];
  const runtime = createRuntime(def, {}, { middleware: [recorder(log)] });
  const event = new Event("NEXT");
  runtime.send(event);
  expect(runtime.getSnapshot().value).toBe("done");
  const events = log.map((entry) => entry.event);
  expect(replay(initialSnapshot(def), events, def, {}).snapshot).toEqual(runtime.getSnapshot());
  expect(Object.isFrozen(events[0])).toBe(true);
});
