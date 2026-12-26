# aifsmjs

Small deterministic FSM library for replayable TypeScript/JavaScript state machines. Definitions are plain data; guards/actions/effects are injected at runtime.

> **Status: 0.7.4 - stable 1.0-track core.** Core FSM, guards, effects, inspect, replay, PBT helpers, scheduler, and sub-machines are live.

## Install

```bash
pnpm add aifsmjs
```

```ts
import { assign, createRuntime, setup } from "aifsmjs";
```

## Quick Start

```ts
type Ctx = { ticks: number };
type Evt = { type: "NEXT" };

const trafficLight = setup<Ctx, Evt>().defineMachine({
  id: "trafficLight",
  initial: "red",
  context: { ticks: 0 },
  states: {
    red: { on: { NEXT: { target: "green", actions: ["bump"] } } },
    green: { on: { NEXT: { target: "yellow", actions: ["bump"] } } },
    yellow: { on: { NEXT: { target: "red", actions: ["bump"] } } },
  },
});

const runtime = createRuntime(trafficLight, {
  actions: {
    bump: assign(({ context }) => ({ ticks: context.ticks + 1 })),
  },
});

runtime.send({ type: "NEXT" });
console.log(runtime.getSnapshot().value); // "green"
```

Prefer `setup<Ctx, Evt>().defineMachine()` for state inference. Use bare `defineMachine<Ctx, Evt, States>()` only when you need explicit generic control.

## Public Surface

| Import | Purpose |
| --- | --- |
| `aifsmjs` | `setup`, `defineMachine`, `createRuntime`, `createMachine`, `step`, `assign`, snapshots, runtime/errors/types. |
| `aifsmjs/guards` | `and`, `or`, `not`, `stateIn`. Guards must be synchronous. |
| `aifsmjs/effects` | `createEnqueuer()` and `runEffects()`. |
| `aifsmjs/inspect` | Read-only middleware helpers: `logger`, `persist`, `recorder`. |
| `aifsmjs/replay` | Pure event-log replay. |
| `aifsmjs/pbt` | fast-check property helpers. |
| `aifsmjs/timer` | `after()` and `createScheduler()`. |

## Replaying a recorder log

Given a log collected with `recorder(log)`, use the same definition and implementations for replay. Import `initialSnapshot` and `RESET_EVENT_TYPE` from `aifsmjs` and `replay` from `aifsmjs/replay`.

```js
const reset = Object.freeze({ type: RESET_EVENT_TYPE });
const events = log.map((entry) => entry.kind === "reset" ? reset : entry.event);
const { snapshot } = replay(initialSnapshot(def), events, def, impl);
```

`reset(event)` records the event you supplied. Convert every reset entry to the sentinel so replay restores the initial snapshot without entry actions or effects. Replay reserves `RESET_EVENT_TYPE` for this operation.

## Resuming from a saved snapshot

`createRuntime()` always starts at the definition's initial state. It cannot start from a saved snapshot. To resume, validate the JSON saved by `persist()` against your machine's states, status and context, then pass the parsed snapshot to the pure `step(def, snapshot, event, impl)`. Sub-machine state is absent from the snapshot.

`persist()` uses `JSON.stringify`, so keep the context to plain JSON values: a `Map` or `Set` is saved as `{}`, a `Date` comes back as a string and a `BigInt` throws.

```js
import { createRuntime, defineMachine, step } from "aifsmjs";
import { persist } from "aifsmjs/inspect";

const def = defineMachine({
  id: "light", initial: "red", context: { ticks: 0 },
  states: {
    red: { on: { NEXT: { target: "green", actions: ["bump"] } } },
    green: { on: { NEXT: { target: "yellow", actions: ["bump"] } } },
    yellow: {},
  },
});
const impl = { actions: { bump: ({ context }) => ({ ticks: context.ticks + 1 }) } };
let saved;
const storage = { setItem(_key, value) { saved = value; } };
const runtime = createRuntime(def, impl, { middleware: [persist({ key: "light", storage })] });
runtime.send({ type: "NEXT" });
runtime.dispose();

// This example accepts only the checkpoint after the first NEXT.
const restored = JSON.parse(saved);
if (restored?.value !== "green" || restored.status !== "active" || restored.context?.ticks !== 1) {
  throw new Error("Invalid checkpoint");
}
const { snapshot, effects } = step(def, restored, { type: "NEXT" }, impl);
console.log(snapshot.value, snapshot.context.ticks); // yellow 2
```

Pass the returned `snapshot` to the next call. `step()` returns effect descriptors in `effects` and leaves execution to your application.

## Lifecycle Rules

- `step(def, snapshot, event, impl)` is pure and returns `{ snapshot, effects, changed }`.
- `createRuntime()` owns mutable runtime state. Per event it commits, then runs middleware, effects, `subscribe` listeners and `'transition'` listeners, in that order.
- `send()`/`reset()` are run-to-completion: a call made from middleware, an effect handler or a listener is queued and runs after the current event's notifications, with the same full sequence.
- Guards and reducers are sync. Thenable guards throw `AsyncGuardError`. A guard name missing from `implementations.guards` throws `UnknownGuardError`, including an empty string.
- Effects are fire-and-forget descriptors. Async rejection is routed to the runtime `"error"` channel; with no `"error"` listener it is dropped (with a `console.warn` outside production).
- `reset()` rewinds to the initial snapshot without running entry actions, and notifies listeners whenever the value, status or context reference changes.
- `dispose()` is idempotent; post-dispose `send()`/`reset()` throw `RuntimeDisposedError`.
- Invalid arguments to `defineMachine`, `createRuntime` and the runtime methods throw `InvalidDefinitionError`, except that a `null` `sub` or an invalid listener `signal` throws `TypeError`.

## Sharp Edges

- Middleware, synchronous effect and subscriber throws happen after snapshot commit. A throw can leave the committed snapshot visible without later notification, and it drops any queued `send()`/`reset()` calls.
- A nested `send()` returns the snapshot committed at the time of the call, not the outcome of its own event. Read `getSnapshot()` after the outermost call returns, or subscribe.
- A listener removed before its turn is skipped unless the same listener is added again before its turn.
- With middleware installed, effect descriptors and their payloads are deep-frozen, except typed arrays. Your event is not frozen unless you pass it on as a payload.
- For an object context other than an array or binary view, a plain-object action result updates fields and keeps the context's prototype. An array or class instance replaces the context. A nullish result keeps the current context, and a non-nullish primitive throws `InvalidActionResultError`.
- Sub-machine replacement builds the new child first: on init failure the old child stays live; on dispose failure the old child is already torn down and the new one is discarded.
- `subRuntime()` keeps returning an externally disposed child until the parent replaces it. Entering a state with a sub-machine creates a fresh child, including on an external self-transition or a reset to that state.
- `setup().defineMachine()` uses `NoInfer` so states infer from `keyof states`; keep regression tests for exact optional property configurations.
- `after()` throws `RangeError` for `NaN`, `Infinity` or a negative delay, and clamps delays above 2^31-1 ms (about 24.8 days). To mean "never", do not schedule.
- Do not perform async I/O inside guards or actions. Send events from effects instead.

## AI Context

- Short guide for AI agents: [`llms.txt`](llms.txt)
- Full generated context: [`llms-full.txt`](llms-full.txt)
- Stability contract: [`STABILITY.md`](STABILITY.md)
- Current review backlog: [`REVIEW.md`](REVIEW.md)
- Release history: [`CHANGELOG.md`](CHANGELOG.md)

## License

MIT
