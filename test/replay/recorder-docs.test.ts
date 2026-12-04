import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import { createRuntime, initialSnapshot, RESET_EVENT_TYPE } from "../../src/index.js";
import { type RecordedEntry, recorder } from "../../src/inspect/index.js";
import { replay } from "../../src/replay/index.js";
import {
  type Ctx,
  type Evt,
  makeImpl,
  type States,
  trafficLight,
} from "../fixtures/traffic-light.js";

it("replays an explicit reset using the README example", () => {
  const readme = readFileSync("README.md", "utf8");
  const example = /## Replaying a recorder log\n[\s\S]*?```js\n([\s\S]*?)\n```/.exec(readme)?.[1];
  if (!example) throw new Error("Missing recorder replay example in README.md");

  const log: RecordedEntry<Ctx, Evt, States>[] = [];
  const impl = makeImpl();
  const live = createRuntime(trafficLight, impl, { middleware: [recorder(log)] });
  live.send({ type: "NEXT" });
  live.reset({ type: "NEXT" });
  const snapshot = runInNewContext(`${example}\nsnapshot`, {
    log,
    impl,
    def: trafficLight,
    initialSnapshot,
    RESET_EVENT_TYPE,
    replay,
  });
  expect(snapshot).toEqual(live.getSnapshot());
});
