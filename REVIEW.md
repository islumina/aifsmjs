# aifsmjs Review

Current review state after the 2026-12-14 review of 0.7.1.

## Current Known Issues / Backlog

| Priority | Area | Status | Notes |
| --- | --- | --- | --- |
| — | Resuming a saved snapshot | Documented | `createRuntime()` always starts at the initial state. The README shows how to validate a saved snapshot and continue with `step()`. |
| P3 | Listener removed and re-added in one round | Documented | Kept as the 1.0 behaviour. Listener sets hold functions, so a listener that is removed and then registered again with the same function during one notification round still fires in that round, where the ai*js fan-out rule treats the re-registration as a new entry that waits for the next event. Deferred: per-registration entries would change the existing dedupe contract (registering the same function twice), which is its own breaking change. |
| P3 | Argument validation outside the definition/runtime boundary | Documented | Kept as the 1.0 behaviour. `step`, `replay`, `evalGuard`, `mergeContext`, the guard combinators, `runEffects`, the inspect middleware factories, the PBT properties and the shape of `on()`'s `signal` option trust their typed arguments, so misuse there can still surface as a bare `TypeError`. Deferred: an error class in the guards/inspect/replay closures and checks on the hot `step()` path cost bytes and time for callers that already pass typed values; STABILITY.md documents the boundary. |
| — | Post-commit synchronous throws | Documented | A middleware, synchronous effect-handler or subscriber throw happens after commit: the snapshot stays committed, later notifications for that event are skipped and queued `send()`/`reset()` calls are dropped (README Sharp Edges, STABILITY.md). An opt-in safer mode is not planned for 0.6.x. |
| — | Effect payloads are deep-frozen when middleware is configured | Documented | Kept from aifsmjs-5 so middleware cannot alter a payload before dispatch; an object passed as an effect payload is frozen with it (README Sharp Edges). The caller's event is never frozen. |
| P3 | Null sub-machine definition | Documented | Kept as the 1.0 behaviour. A null `sub` currently throws `TypeError`. Reporting `InvalidDefinitionError` would change the error class seen by JavaScript callers. |
| P2 | Rejected promises from invalid async guards | Documented | Kept as the 1.0 behaviour. A synchronous guard returning a rejected promise throws `AsyncGuardError` and leaves the rejection visible to the host. Observing the rejection would change host error reporting and could invoke a custom thenable. |
| P2 | Standalone `runEffects` with mixed failures | Documented | Kept as the 1.0 behaviour. A later synchronous throw prevents returning promises from earlier handlers. Consuming their rejections would change host error reporting. |
| P3 | Inline guards in `guardsFalseNoTransition` | Documented | Kept as the 1.0 behaviour. The property forces named guards false but still invokes inline guards. Forcing inline guards false would change callback execution and the property’s existing tested verdict. |
| P3 | Undefined handle from an injected timer | Documented | Kept as the 1.0 behaviour. Cancellation suppresses delivery but skips `clearTimeout(undefined)`. Calling a custom clear hook on this path could introduce a throw. |
| — | Size headroom | Note | 5,052 / 6,700 B (`dist/index.js`), 2,504 / 3,300 B (`dist/replay/index.js`) and 6,628 / 8,800 B (`dist/pbt/index.js`) after reducing per-send allocations (budgets unchanged). |

## Fixed Summary

- An empty guard name resolves in `implementations.guards` like any other name instead of letting the transition through.
- The defineMachine JSDoc now covers validation of nested transitions, guards and initial sub-state cycles.
- The context equality helper documentation no longer advertises an older Node version than package.json supports.
- The example index and form wizard header describe the implemented transitions and validation.
- The examples guide distinguishes running TypeScript with tsx from checking types.
- The READMEs, stability contract and public JSDoc cover child replacement on reset and external self-transition.
- The stability contract and freezeSnapshot JSDoc describe the traversal of plain objects and arrays and the exception for binary views.
- The READMEs and the InvalidActionResultError JSDoc reflect the replacement behaviour covered by the mergeContext tests.
- The recorder copies the event type even when it is inherited or non-enumerable, preserving the transition during replay.
- Runtime listener registration checks for abort or disposal after attaching the external abort listener and removes it if setup was interrupted.
- An injected `clearTimeout` error propagates after the cancelled timer releases its pending entry and attempts to detach its abort listener, even if detaching throws.
- Both timer entry points honour a signal aborted during timer setup, including an injected timer that invokes its callback before returning.
- Both timer entry points attempt to detach their abort listener if the injected `setTimeout` throws and preserve the original error.
- Async guards are rejected at definition/runtime boundaries.
- Reset snapshot integrity and immutable snapshot behavior are covered.
- Scheduler abort listeners are cleaned up after cancel/fire.
- Sub-machine child abort/dispose listener leaks were fixed.
- Object.prototype keys (`toString`, `constructor`, ...) are no longer treated as declared transitions/guards/actions/effects; only own keys resolve (aifsmjs-1).
- `deepFreeze` no longer throws on binary data (`ArrayBuffer` views) in context or event payloads, in dev or via middleware in production (aifsmjs-2).
- `deepFreeze` recurses through already shallow-frozen objects (e.g. effect descriptors), so middleware can no longer mutate an effect payload before dispatch, and an already-frozen dev context is still deep-frozen (aifsmjs-5).
- Runtime event listeners are isolated per-listener: a throwing `'dispose'`/`'error'` listener no longer prevents later listeners for the same event from running (aifsmjs-6).
- `assignDoesNotMutate` detects mutation by structural fingerprint instead of `structuredClone`, so it no longer false-fails on class-instance or callback-bearing context (aifsmjs-12).
- `setup().defineMachine()` infers `States` from `keyof states` only, so a terminal state written as `{}` or `{ final: true }` no longer collapses the inferred union (aifsmjs-13).
- PBT's `snapshotAlwaysFrozen`/`reachableStatesSubsetDeclared`/`replayEqualsFold` runtimes no longer dispatch real effects during generated command runs (aifsmjs-16, first half).
- `createScheduler().after()` merges `signal`/`setTimeout`/`clearTimeout` field-by-field with `??`, so an explicitly-undefined per-call option no longer silently drops the scheduler's default (aifsmjs-18).
- `MachineConfig` is re-exported from the root barrel, and the README/README_ZHTW `aifsmjs/effects` row now names the real export (`createEnqueuer()`, not `enqueue.effect()`) (aifsmjs-21).
- An explicit `context: undefined` in `defineMachine`/`setup().defineMachine` now defaults to `{}` like an absent key (aifsmjs-19).
- `IS_DEV` reads `process.env.NODE_ENV` directly (inside try/catch), so bundler define-replacement in Vite/webpack 5 browser builds enables dev-mode deep-freezing (aifsmjs-20).
- `scripts/check-size.mjs` no longer claims a README "Size budget" bullet mirrors its caps; README carries no such content (aifsmjs-22).
- 0.6.0: `send()`/`reset()` are run-to-completion with a FIFO mailbox, so an effect handler's or listener's `send()` is notified after the outer event, and a child listener's call into the parent can no longer run mid-transition (aifsmjs-3, aifsmjs-10).
- 0.6.0: middleware passes the caller's event unfrozen in every `NODE_ENV` (aifsmjs-4).
- 0.6.0: `reset()` notifies when the status or context reference changes, not only the value (aifsmjs-7).
- 0.6.0: sub-machine replacement is prepare-then-commit; an init failure leaves the old child live, and a parent disposed mid-swap no longer adopts the new child (aifsmjs-8).
- 0.6.0: `send()` reuses `step()`'s guard pass (internal `stepWithMeta`) to decide the sub lifecycle; guards run once per event (aifsmjs-9).
- 0.6.0: `mergeContext` keeps an object context's prototype and rejects primitive patches with `InvalidActionResultError` (aifsmjs-11).
- 0.6.0: an async effect rejection with no `'error'` listener is reported by a dev-only `console.warn` (aifsmjs-14).
- 0.6.0: `defineMachine` rejects a sub-machine cycle through initial states (aifsmjs-15).
- 0.6.0: the PBT properties dispose every generated run's runtime (aifsmjs-16, second half).
- 0.6.0: `after()` validates `ms`/`fn` and clamps delays above 2^31-1 ms (aifsmjs-17).
- 0.6.0 family rules: listeners removed mid-dispatch are skipped; argument misuse at the definition/runtime boundary throws `InvalidDefinitionError`; `package.json` `exports` nest `types` under `import`/`require` with `.d.cts` types, checked by the recursive `verify-exports`.
- 0.6.0 size: tsup's shared `__export` chunk (paid by every entry), the unreachable child parent-abort wiring and duplicated transition-pick/plain-object helpers were removed.
- 0.7.0: PBT `SendCommand.toString()` uses `fc.stringify`, so a `BigInt` or cyclic event payload no longer hides the counterexample behind `[object Object]` (2026-11 review F1).
- 0.7.0: `createMachine()` accepts `MachineConfig` like `defineMachine`, so omitting `context` type-checks (2026-11 review F2).
- 0.7.0: recorder logs distinguish sends and resets via `MiddlewareContext.kind` / `RecordedEntry.kind`, freeze a shallow copy of recorded events, and `replay()` restores the initial snapshot on `RESET_EVENT_TYPE` (`1d915ea`).
- 0.7.0: async effect rejection handling wraps `emit("error", ...)` in `try/catch`, so a throwing `"error"` listener still runs later listeners and never produces an unhandled promise rejection.
- 0.7.0: `createRuntime()` validates `options.middleware` by index so sparse array holes throw `InvalidDefinitionError`.
- `runtime.can(event)` validates `event` with `InvalidDefinitionError` matching `send()`/`reset()`, and non-object events (including function expandos and arrays) are rejected across `send()`/`reset()`/`can()`.
- `defineMachine()` validates `stateDef.on` when defined with `assertObject()`, rejecting non-object `on` values (`123`, `"a"`, `null`, `false`, `[]`) with `InvalidDefinitionError`.
- `runtime.on()` / `onTransition()`, `after()`, and `createScheduler().after()` attach `signal.addEventListener` before registering listeners or scheduling timers, preventing leaked listeners or orphaned timers when `signal` is malformed.

## Verification Baseline

- `pnpm typecheck`
- `pnpm test`
- `pnpm verify:docs`
- `pnpm verify:exports`
- `pnpm verify:dist`
- `pnpm verify:llms`
- `pnpm check:size`
