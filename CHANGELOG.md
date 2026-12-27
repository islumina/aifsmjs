# Changelog

All notable changes to aifsmjs are summarized here.

## [1.0.0] - 2026-12-27

The first stable release. The code is the same as in 0.8.0.

### Documentation

- STABILITY.md states what 1.0 covers.

## [0.8.0] - 2026-12-26

- Changed: an empty string in a transition's `guard` is now looked up in `implementations.guards` like any other name, and throws `UnknownGuardError` when it is missing. It used to let the transition through, so a blank condition in generated data opened a gated transition. Leave `guard` out for a transition without a guard. Other falsy values outside the declared type, such as `false`, no longer pass either; `null` still means no guard.
- Docs: clarified how `persist()` serialises context values and when serialisation fails.

## [0.7.4] - 2026-12-26

- Docs: clarified argument errors, middleware payload freezing and when a removed listener can still run.
- `engines.node` is now `>=18.0.0` (was `>=22.0.0`). The shipped code runs on Node 18 and 20; only the build and test tools need Node 22. With the old range, `npm install aifsmjs` on Node 18 or 20 installed 0.6.0 without a warning. CI now loads every entry point on Node 18 and 20.
- Docs: showed how to resume a saved snapshot with `step()` and clarified that `createRuntime()` always starts at the initial state.
- Docs: every public export now has a comment in the type declarations.
- Docs: `llms.txt` is now a short guide with imports, an example and the rules that signatures do not show. `llms-full.txt` no longer repeats the changelog and the contributor rules.

## [0.7.3] - 2026-12-25

### Performance

- Reduced allocations and latency in `runtime.send()` for taken transitions, unknown events and rejected guards. No API or behaviour changes.

## [0.7.2] - 2026-12-23

- Docs: corrected the definition JSDoc to describe recursive sub-machine validation.
- Docs: removed the obsolete Node 18 support claim from the PBT JSDoc.
- Docs: updated the form wizard description to match its back and next transitions and submit guard.
- Docs: corrected the description of how the examples run under tsx.
- Docs: aligned the sub-machine JSDoc with its stable status and documented when reset and re-entry create a fresh child.
- Docs: specified which nested values are frozen in development snapshots.
- Docs: clarified when an action merges, replaces or retains an object context.
- Fixed: recorder logs preserve an inherited or non-enumerable event type, so a native `Event` can drive the same transition during replay.
- Fixed: `on()` and `onTransition()` discard a pending registration and detach its abort listener if the signal aborts or the runtime is disposed during setup.
- Fixed: A throwing `clearTimeout` now releases the cancelled timer's abort listener and scheduler entry. Its original error still propagates if detaching the signal also throws, leaving later timers pending during `cancelAll()`.
- Fixed: Aborting inside an injected `setTimeout` cancels the timer as soon as its handle becomes available and leaves the scheduler with no pending entry. A failed clear after this abort still returns a cancelled handle.
- Fixed: `after()` and `createScheduler().after()` attempt to detach their abort listener when the injected `setTimeout` throws and preserve its original error.

## [0.7.1] - 2026-12-10

- Fixed: `runtime.can(event)` now validates that `event` is a non-null, non-array object with a string `type` (throwing `InvalidDefinitionError`, matching `send()` and `reset()`), and `send()` / `reset()` / `can()` now reject function expandos carrying a `type` property.
- Fixed: `defineMachine()` / `setup().defineMachine()` / `createMachine()` now validate `stateDef.on` when defined is a non-null, non-array object, throwing `InvalidDefinitionError` (`aifsmjs: state "<name>".on must be an object`) instead of silently ignoring numbers/booleans/arrays or iterating string characters.
- Fixed: `runtime.on()` / `runtime.onTransition()`, `after()`, and `createScheduler().after()` now attach `signal.addEventListener` before registering the listener, scheduling `setTimeout`, or tracking a pending timer, so a malformed `signal` throws `TypeError` without leaking a listener or timer.
- Docs: added the Traditional Chinese translation of `Replaying a recorder log` to `README_ZHTW.md` and listed `can` under `STABILITY.md`'s boundary check list.

## [0.7.0] - 2026-12-10

### Breaking

- `engines.node` is now `>=22.0.0` (was `>=18.0.0`). Node 18 and 20 are end-of-life and were never tested in CI. CI now runs Node 22, 24 and 26; releases publish from Node 26 (Active LTS).
- `MiddlewareContext` and `RecordedEntry` have a new required field `kind: "send" | "reset"`, so middleware and recorder logs can tell a send from a reset that carries the same event. Code that builds a `MiddlewareContext` or `RecordedEntry` object literal by hand (for example in a middleware unit test) must add `kind`. The README shows how to convert a recorder log into replay input.

### Changes

- Fixed: Replay accepts the reset sentinel and restores the definition's initial snapshot without running entry actions or adding effects.

- Fixed: The recorder freezes a shallow copy of each event, preserving its top-level fields when the caller reuses the original object.

- Fixed: `aifsmjs/pbt`'s generated send commands format their event with `fc.stringify` instead of `JSON.stringify`, so an event payload holding a `BigInt` or a cycle no longer makes `toString()` throw and the counterexample (and the determinism-violation message) shows `send({...})` instead of `[object Object]`.
- Fixed: `createMachine()` takes a `MachineConfig` (the parameter type of `defineMachine`) instead of a `MachineDef`, so a definition that omits `context` type-checks (it already defaulted to `{}` at runtime) instead of failing with TS2345; this only widens the accepted type.
- Fixed: a throwing `"error"` listener during async effect rejection handling no longer produces an unhandled promise rejection (later `"error"` listeners still run, and the throw is swallowed inside the fire-and-forget `.catch()` handler).
- Fixed: `createRuntime()` now checks `options.middleware` by index so sparse arrays with empty slots are rejected with `InvalidDefinitionError` instead of passing `Array.prototype.every()` and failing later at dispatch.
- Changed: enabled `minify: true` in `tsup.config.ts` (matching `aiecsjs`); measured gzip closures dropped to `index` 4,934 / 6,700 B, `guards` 905 / 1,500 B, `effects` 1,072 / 1,700 B, `inspect` 289 / 1,000 B, `replay` 2,455 / 3,300 B, `pbt` 6,519 / 8,800 B, and `timer` 718 / 1,200 B.

## [0.6.0] - 2026-09-29

### Breaking

- `Runtime.send()` / `Runtime.reset()`: a call made while the runtime is already processing an event (from middleware, an effect handler, a `subscribe` or `'transition'` listener, or a child runtime's listener) is now queued and processed after the current event's last notification (run-to-completion) instead of running inside it, because the README-recommended "send from an effect" pattern delivered notifications in reverse and left subscribers holding a stale snapshot; the nested call returns the snapshot committed at that moment, and an error from a queued event propagates from the outermost call. Migration: read `getSnapshot()` after the outer `send()`/`reset()` returns (or subscribe) instead of using a nested call's return value or reading the snapshot right after it, and catch errors around the outermost call rather than around a nested `send()`.
- `Runtime.subscribe()` / `Runtime.on()` / `Runtime.onTransition()`: a listener removed while a notification is running (by its unsubscribe function, `once`, its `signal`, or `dispose()`) is now skipped for the rest of that round instead of still receiving the in-flight event, per the ai*js fan-out re-entrancy rule. Migration: if a removed listener must still see the current event, remove it after the call returns (for example `queueMicrotask(off)`), and do not rely on the remaining listeners running after a mid-notification `dispose()`.
- `mergeContext()` / action results: for an object context (not an array or binary view) a plain-object patch is now merged into a copy that keeps the context's prototype, where a class-instance context used to be replaced by the bare patch and lose its other fields and methods, and a non-nullish primitive result such as `false` or `0` now throws `InvalidActionResultError` from `step()`/`send()` instead of replacing the context. Migration: return a plain-object partial (or `undefined`) from actions on object contexts; to replace the context wholesale, return a new instance or array (non-plain objects still replace it).
- `Runtime.send()` / `Runtime.reset()` sub-machine lifecycle: when a transition replaces a child, the new child is now constructed before the old child is disposed, so an init failure leaves the old child live and still returned by `subRuntime()` (it used to be disposed first, leaving `undefined`). Migration: code that runs while a new child is being created must not assume the previous sibling child is already disposed, and code that expected `subRuntime()` to be `undefined` after a `SubMachineError` with `phase: "init"` should expect the previous child.
- `after()` / `createScheduler().after()`: an `ms` that is `NaN`, `±Infinity`, negative or not a number now throws `RangeError`, and a non-function `fn` throws `TypeError`, synchronously and before any timer is set (they used to fire after about 1 ms, or throw later from inside the timer), and a finite delay above 2^31-1 ms is clamped to 2^31-1 instead of firing almost at once. Migration: pass a finite `ms >= 0` and a function; callers using `Infinity` to mean "never" should simply not schedule.
- `defineMachine()` / `setup().defineMachine()` / `createMachine()` / `createRuntime()` / `Runtime.send()` / `Runtime.reset()` / `Runtime.subscribe()` / `Runtime.on()` / `Runtime.onTransition()`: argument misuse now throws `InvalidDefinitionError` (`aifsmjs: <subject> must be <constraint>`) at the call — a non-object definition, `states`, state or transition entry; a non-object `impl` or options object, or a `middleware` option that is not an array of functions; an event that is not an object with a string `type`; a non-function listener or an unknown `on()` event type — instead of a bare `TypeError` (at the call or at a later `send()`), a listener that threw at every notification, or a silently accepted value. Migration: pass `{}` as `impl` when a machine uses no named implementations, pass object events with a string `type` and function listeners, and catch `InvalidDefinitionError` where you caught `TypeError`.

### Changes

- Added: `InvalidActionResultError` (root export, `name === "InvalidActionResultError"`, with the offending `actionName`) for an action that returns a non-nullish primitive for an object context.
- Added: `mergeContext(current, patch, actionName?)` takes an optional action name for that error (default `"<inline>"`).
- Changed: `InvalidDefinitionError` is also the argument-validation error of the definition/runtime boundary; its non-object `states` message now reads `aifsmjs: definition states must be an object`.
- Changed: an async effect rejection with no `'error'` listener (none registered, or cleared by `dispose()`) is still discarded, but is now reported via `console.warn` when `NODE_ENV !== "production"`; production behaviour is unchanged and it never becomes an unhandled rejection.
- Changed: `aifsmjs/pbt`'s `properties` is a frozen object carrying the same eight functions instead of a module namespace object, which drops tsup's shared `__export` helper chunk (about 210 B gzip) from every subpath entry.
- Changed: `step()` returns a shared frozen empty `effects` array when nothing fires.
- Changed: size budgets in `scripts/check-size.mjs` (maintainer-approved for 0.6.0): `dist/index.js` 6,500 -> 6,700 B and `dist/pbt/index.js` 8,500 -> 8,800 B, other budgets unchanged; measured gzip closures 0.5.9 -> 0.6.0: index 6,359 -> 6,654, guards 1,375 -> 1,161, effects 1,574 -> 1,365, inspect 552 -> 329, replay 3,115 -> 3,139, pbt 8,471 -> 8,718, timer 1,071 -> 1,018 B.
- Fixed: transition/implementation lookups (`state.on[event.type]`, guard/action/effect refs) now resolve by own key only, so an undeclared event type or ref named after an `Object.prototype` member (`toString`, `constructor`, `__proto__`, ...) is no longer treated as a declared transition.
- Fixed: `deepFreeze` no longer throws on binary data (`ArrayBuffer` views, e.g. `Uint8Array`) reached through context or event payloads, in dev snapshots or via middleware in production.
- Fixed: `deepFreeze` recurses through an object that is already shallow-frozen (e.g. an effect descriptor), instead of stopping there — middleware can no longer mutate an effect payload before dispatch, and an already shallow-frozen dev context is still deep-frozen.
- Fixed: runtime event listeners are isolated per-listener — a throwing `'dispose'` or `'error'` listener no longer prevents later listeners for the same event from running.
- Fixed: `assignDoesNotMutate` detects mutation by a structural fingerprint instead of `structuredClone`, so it no longer false-fails for a pure machine whose context holds a class instance or a callback.
- Fixed: `setup().defineMachine()` infers `States` from `keyof states` only, so a terminal state written as `{}` or `{ final: true }` no longer collapses the inferred state union.
- Fixed: an explicit `context: undefined` passed to `defineMachine` / `setup().defineMachine` now defaults to `{}`, the same as an absent `context` key.
- Fixed: dev-mode detection reads `process.env.NODE_ENV` directly, so Vite / webpack 5 define-replacement enables dev-only deep-freezing in browser builds that have no `process` global.
- Fixed: the PBT `snapshotAlwaysFrozen` and `reachableStatesSubsetDeclared` properties no longer dispatch real effects while driving generated commands through a runtime.
- Fixed: `createScheduler().after()` merges `signal`/`setTimeout`/`clearTimeout` field-by-field with `??` instead of an object spread, so an explicitly-undefined per-call option no longer silently overrides the scheduler's default.
- Fixed: `MachineConfig`, the parameter type of `defineMachine`, is re-exported from the package root.
- Fixed: `reset()` now notifies subscribers, middleware (`changed: true`) and `'transition'` listeners when the context reference (or status) differs from the initial snapshot; it used to compare the state value alone and stay silent.
- Fixed: middleware no longer deep-freezes the caller's event object (and its payload graph) in any `NODE_ENV`; `MiddlewareContext.event` is the caller's object, passed unfrozen.
- Fixed: a parent `send()`/`reset()` issued from a child's `'dispose'` listener during a transition is queued until the transition commits, so a live child can no longer be left in a state that has no `sub`.
- Fixed: a parent disposed by a child's `'dispose'` listener during a transition no longer adopts the replacement child; the replacement is disposed and `subRuntime()` returns `undefined`.
- Fixed: `send()` decides whether a same-value transition is external from the guard pass that produced the snapshot, so each guard runs once per event and a non-idempotent guard can no longer desync the sub-machine lifecycle from the committed state.
- Fixed: `defineMachine()` rejects a sub-machine cycle through initial states with `InvalidDefinitionError` instead of letting `createRuntime()` recurse until the stack overflows; self-references through non-initial states stay legal.
- Fixed: `snapshotAlwaysFrozen`, `reachableStatesSubsetDeclared` and `replayEqualsFold` dispose the runtime they create for each generated run, so its `AbortSignal` fires and no run leaks a live runtime.
- Fixed: `package.json` `exports` nests `types` under `import` and `require` (`require.types` points at the `.d.cts` files) for every subpath, so `node16` / `nodenext` CommonJS consumers no longer hit TS1479 / TS1471; `verify-exports` walks nested conditions.
- Docs: corrected the `aifsmjs/effects` Public Surface row (README/README_ZHTW) to name the real export, `createEnqueuer()`, instead of `enqueue.effect()`.
- Docs: STABILITY.md's Behavioral Contract states the run-to-completion and fan-out clauses, the reset, merge, argument-validation and timer rules, and the new sub-machine order; README and README_ZHTW Lifecycle Rules and Sharp Edges mirror them, and the `Runtime` / `MiddlewareContext` JSDoc says the same.

## [0.5.9] - 2026-06-29

- Fixed: `dispose()` never throws and always completes teardown even if a `'dispose'` event listener throws (external-signal abort cleanups no longer leak); restores the never-throws / idempotency contract.
- Fixed: sub-machine definitions are now deep-validated at construction — an unknown transition target or a declared-async guard inside a `sub` is rejected by `defineMachine` (with a cycle guard) instead of surfacing only at `child.send()`.
- Fixed: PBT replay/assign oracles use structural deep-equality (`node:util` `isDeepStrictEqual`) instead of `JSON.stringify`, which mis-handled key order, `undefined` keys, `Map`/`Set`/`Date`, and `BigInt`.
- Docs: clarified that `replay()` reproduces parent value+context only (sub-machine state is not modelled) and that production snapshots are frozen at the top level only.

## [0.5.8] - 2026-06-14

- Documentation-only slimming pass across README, stability notes, review backlog, and LLM context. Family version alignment at 0.5.8 — no runtime or API change. `setup().defineMachine()` inference tests and an opt-in safer mode for post-commit synchronous throws remain documented follow-ups.

## [0.5.6] - 2026-06-10

- Hardened async guard rejection, reset snapshot integrity, sub-machine lifecycle cleanup, and scheduler abort cleanup.
- Clarified fire-and-forget effect semantics and post-commit ordering.
- Regenerated generated LLM context from canonical docs.

## Older releases

- `0.5.5` through `0.5.1` focused on release hygiene, docs accuracy, property tests, and lifecycle regressions.
- `0.4.x` stabilized sub-machine lifecycle semantics.
- `0.3.x` added inspect/replay/PBT/timer helpers and dependency reduction.
- `0.2.x` hardened definitions, guard/action resolution, and examples.
- `0.1.x` introduced `defineMachine`, `createRuntime`, `step`, `assign`, snapshots, and core error classes.
