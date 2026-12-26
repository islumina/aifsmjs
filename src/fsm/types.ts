// All public types live here so AI agents and humans can read the entire
// public surface in one file.

/**
 * The type selects a handler. Enqueuing freezes the descriptor and keeps the payload
 * by reference. Middleware also applies `deepFreeze` to the payload.
 */
export type Effect = Readonly<{ type: string; payload?: unknown }>;

/**
 * Records effects in call order. Only the runtime dispatches them automatically, after commit.
 */
export type Enqueuer = Readonly<{
  effect: (type: string, payload?: unknown) => void;
}>;

/** Guards see the triggering event and the snapshot context before any exit action runs. */
export type GuardArgs<Ctx, Evt> = Readonly<{
  context: Ctx;
  event: Evt;
  /**
   * Optional guard registry, threaded by `evalGuard` so combinators can resolve
   * string refs nested inside `and / or / not`. Inline user guards may safely
   * ignore this field — it is `undefined` when guards are evaluated outside of
   * `evalGuard` (e.g. in unit tests calling the function directly).
   */
  guards?: Readonly<Record<string, Guard<Ctx, Evt>>>;
  /**
   * Current state value, threaded by `evalGuard` from the live snapshot. Used
   * by the `stateIn` combinator. `undefined` when guards are called outside of
   * a lifecycle evaluation.
   */
  value?: string;
}>;

/**
 * Return synchronously without side effects. A call to `can()` does not cache the
 * result for `send()`.
 */
export type Guard<Ctx, Evt> = (args: GuardArgs<Ctx, Evt>) => boolean;

/**
 * Each action receives the triggering event and the context left by the previous action.
 * Return a plain partial object for a shallow merge into an object context, or nothing
 * to keep it (see `mergeContext` for arrays and binary views).
 * `enqueue.effect()` only records work for dispatch after commit.
 */
export type Action<Ctx, Evt> = (args: {
  context: Ctx;
  event: Evt;
  enqueue: Enqueuer;
}) => Partial<Ctx> | void;

/**
 * The runtime passes the descriptor, committed context, triggering event and a signal that
 * aborts on disposal. Handlers start in enqueue order without awaiting promises. Synchronous
 * errors propagate after commit and rejections go to the runtime error channel.
 */
export type EffectHandler<Ctx, Evt> = (
  effect: Effect,
  args: { context: Ctx; event: Evt; signal: AbortSignal },
) => void | Promise<void>;

/**
 * Names resolve in `impl.guards`, including an empty string. A missing name throws `UnknownGuardError`.
 */
export type GuardRef<Ctx, Evt> = string | Guard<Ctx, Evt>;
/** A name resolves in `impl.actions` only when execution reaches that action. */
export type ActionRef<Ctx, Evt> = string | Action<Ctx, Evt>;

/**
 * Without a target the transition is internal and runs only its own actions.
 * Targeting the current state runs exit, transition and entry actions in that order.
 */
export type TransitionDef<Ctx, Evt, States extends string> = Readonly<{
  target?: States;
  guard?: GuardRef<Ctx, Evt>;
  actions?: readonly ActionRef<Ctx, Evt>[];
}>;

/**
 * A single transition as written in a `StateDef.on` map. Either the full
 * {@link TransitionDef} object form, or the string shorthand `"targetState"`
 * (à la XState) which the resolver normalizes to `{ target: "targetState" }`
 * before processing. The shorthand carries no guard or actions.
 *
 * @since 0.5.3
 */
export type TransitionConfig<Ctx, Evt, States extends string> =
  | States
  | TransitionDef<Ctx, Evt, States>;

/**
 * @since 0.3.0
 *
 * A nested machine definition attachable to StateDef.sub. The type parameters
 * are independent from the parent machine's <Ctx, Evt, States>; sub-machines
 * may have entirely unrelated context and event shapes.
 *
 * This is an alias for MachineDef — sub-machines have the same definition
 * shape as top-level machines. The relationship is purely lifecycle:
 * a sub-machine instance is created when its parent state becomes active
 * and disposed when the parent state exits.
 */
export type SubMachineDef<
  SubCtx,
  SubEvt extends { type: string },
  SubStates extends string,
> = MachineDef<SubCtx, SubEvt, SubStates>;

/**
 * Events with no matching transition are ignored. There is no `after` field. For a delay,
 * start a timer in an effect or use `aifsmjs/timer` to send a later event.
 */
export type StateDef<Ctx, Evt, States extends string> = Readonly<{
  /** Try transitions in order. The first with no guard or a passing guard wins. */
  on?: Readonly<
    Record<
      string,
      TransitionConfig<Ctx, Evt, States> | readonly TransitionConfig<Ctx, Evt, States>[]
    >
  >;
  /**
   * Runs after transition actions on entry, including self-targets, but never on start or reset.
   */
  entry?: readonly ActionRef<Ctx, Evt>[];
  /** Runs before transition actions when a target is specified, including the current state. */
  exit?: readonly ActionRef<Ctx, Evt>[];
  /** Defaults to false. A final state ignores all transitions, even those listed in `on`. */
  final?: boolean;
  /**
   * Optional sub-machine. When the runtime enters a state with `sub`,
   * the sub-machine is lazily instantiated; when it exits, the sub-machine
   * is disposed. See STABILITY.md for the lifecycle contract.
   *
   * The generic parameters are erased to `any` because sub-machine type
   * parameters are intentionally independent from the parent's `Ctx` / `Evt`
   * / `States`. `MachineDef`'s generics are invariant (guards / actions
   * consume them), so the storage position must use `any` rather than
   * `unknown`. Caller narrows via `runtime.subRuntime() as Runtime<...>`.
   *
   * @since 0.3.0
   */
  // biome-ignore lint/suspicious/noExplicitAny: see JSDoc — invariant generic escape hatch
  sub?: MachineDef<any, any, any>;
  /**
   * Implementations for `sub`. Ignored if `sub` is absent. Defaults to `{}`
   * (only inline guards and actions are available, and effects are skipped).
   *
   * @since 0.3.0
   */
  // biome-ignore lint/suspicious/noExplicitAny: same reason as `sub` above
  subImpl?: Implementations<any, any>;
}>;

/**
 * The initial state and all targets must be declared in `states`. Start and reset reuse the
 * initial context by reference.
 */
export type MachineDef<Ctx, Evt extends { type: string }, States extends string> = Readonly<{
  id: string;
  initial: States;
  context: Ctx;
  states: Readonly<Record<States, StateDef<Ctx, Evt, States>>>;
}>;

/**
 * Input shape accepted by `defineMachine` / `setup().defineMachine`. Identical
 * to {@link MachineDef} except `context` is **optional** — when omitted it
 * defaults to `{}` (paired with the `Ctx = Record<string, never>` default type
 * parameter). The returned value is always a fully-normalized
 * {@link MachineDef} with `context` present, so downstream consumers are
 * unaffected.
 *
 * @since 0.5.3
 */
export type MachineConfig<Ctx, Evt extends { type: string }, States extends string> = Readonly<{
  id: string;
  initial: States;
  states: Readonly<Record<States, StateDef<Ctx, Evt, States>>>;
}> &
  // `context` may be omitted only when `Ctx` has no required properties (e.g. the
  // default `Record<string, never>`). If `Ctx` has required fields it must be
  // supplied, so omitting it can't silently default to `{}` and crash at runtime.
  (Record<string, never> extends Ctx ? { readonly context?: Ctx } : { readonly context: Ctx });

/**
 * Captures one machine without its child. The snapshot is frozen, but nested context can
 * remain mutable in production.
 */
export type Snapshot<Ctx, States extends string> = Readonly<{
  value: States;
  context: Ctx;
  status: "active" | "final";
}>;

/**
 * Only own keys resolve. Missing named guards or actions throw when reached, while unhandled
 * effects are skipped.
 */
export type Implementations<Ctx, Evt> = Readonly<{
  guards?: Readonly<Record<string, Guard<Ctx, Evt>>>;
  actions?: Readonly<Record<string, Action<Ctx, Evt>>>;
  effects?: Readonly<Record<string, EffectHandler<Ctx, Evt>>>;
}>;

/**
 * A match produces a new snapshot and effects in enqueue order without dispatching them. A
 * miss returns the original snapshot and no effects.
 */
export type StepResult<Ctx, States extends string> = Readonly<{
  snapshot: Snapshot<Ctx, States>;
  effects: readonly Effect[];
  /** True whenever a transition fires, even a targetless no-op. False when none matches. */
  changed: boolean;
}>;

/**
 * Sentinel event type that `Runtime.reset()` synthesises when the caller does
 * not pass an explicit event. Middleware receives it through
 * `MiddlewareContext.event`. Exposed so user code can discriminate.
 */
export const RESET_EVENT_TYPE = "@@aifsmjs/RESET" as const;
/**
 * A reset without an explicit event supplies this sentinel. Replay treats its type as a reset.
 */
export type ResetEvent = Readonly<{ type: typeof RESET_EVENT_TYPE }>;

/**
 * A frozen view of a commit. Use `kind` to identify resets even when the caller supplied an
 * event.
 */
export type MiddlewareContext<Ctx, Evt, States extends string> = Readonly<{
  kind: "send" | "reset";
  prev: Snapshot<Ctx, States>;
  next: Snapshot<Ctx, States>;
  /**
   * The triggering event. May be the user's `Evt` (from `send()` or an
   * explicit `reset(event)`) or the `ResetEvent` sentinel emitted by a
   * `reset()` with no event argument. This is the caller's event object,
   * passed unfrozen; treat it as read-only.
   */
  event: Evt | ResetEvent;
  /** Recorded effects frozen with `deepFreeze`, even when dispatch is disabled. */
  effects: readonly Effect[];
  /** A transition fired, or reset changed the value, status or context reference. */
  changed: boolean;
}>;

/**
 * Runs after commit, even on a miss, before effect dispatch. Skipping `next()` skips only
 * later middleware. Calling it twice throws.
 */
export type Middleware<Ctx, Evt, States extends string> = (
  ctx: MiddlewareContext<Ctx, Evt, States>,
  next: () => void,
) => void;

/**
 * Emitted for every transition, even when value and context stay the same.
 * A reset also emits this event if the value, status or context reference changes.
 */
export type RuntimeTransitionEvent<Ctx, Evt, States extends string> = Readonly<{
  prev: Snapshot<Ctx, States>;
  next: Snapshot<Ctx, States>;
  event: Evt | ResetEvent;
  effects: readonly Effect[];
  changed: boolean;
}>;

/**
 * Payload of the `'error'` runtime event — currently emitted for async effect
 * handler rejections (which would otherwise become unhandled). With no
 * `'error'` listener (none registered, or cleared by `dispose()`) a rejection
 * is discarded; outside production (`NODE_ENV !== "production"`) it is also
 * reported via `console.warn`. Synchronous throws from effect handlers and
 * middleware still propagate to the caller of `send()` / `reset()`.
 */
export type RuntimeErrorEvent<Evt> = Readonly<{
  error: unknown;
  event: Evt | ResetEvent | undefined;
}>;

/**
 * Transition listeners run after subscribers, error listeners receive async effect rejections
 * and dispose listeners receive undefined after the signal aborts.
 */
export type RuntimeEventMap<Ctx, Evt, States extends string> = {
  transition: RuntimeTransitionEvent<Ctx, Evt, States>;
  error: RuntimeErrorEvent<Evt>;
  dispose: void;
};

/**
 * To resume a saved snapshot, use `step()` as `createRuntime()` always starts at `initial`.
 * In a final state, `send()` keeps the same snapshot and runs middleware with `changed: false`.
 * No transition fires and `can()` returns false.
 */
export interface Runtime<Ctx, Evt extends { type: string }, States extends string> {
  /**
   * Returns the last committed snapshot by reference, even after disposal. Read it again after a
   * transition or reset.
   */
  getSnapshot(): Snapshot<Ctx, States>;
  /** Alias for `getSnapshot()`. */
  snapshot(): Snapshot<Ctx, States>;
  /**
   * Process `event`: `step()` -> sub-machine lifecycle -> commit ->
   * middleware -> effects -> `subscribe` listeners -> `'transition'`
   * listeners, then return the committed snapshot.
   *
   * Run-to-completion: a `send()`/`reset()` made while this runtime is already
   * processing an event (from middleware, an effect handler, a listener, or a
   * child runtime's listener) is queued FIFO and processed after the current
   * event's last notification, with the same full sequence. Such a nested
   * call returns the snapshot committed at the time of the call, not the
   * outcome of its own event — read `getSnapshot()` after the outermost call
   * returns (or subscribe). A throw from any queued event discards the rest
   * of the queue and propagates from the outermost call.
   *
   * Throws `RuntimeDisposedError` after `dispose()`, and
   * `InvalidDefinitionError` when `event` is not an object with a string
   * `type`.
   */
  send(event: Evt): Snapshot<Ctx, States>;
  /**
   * Predict whether sending `event` would fire a transition. Reuses
   * `resolveTransitions` + `evalGuard` without applying any actions. Guards
   * are expected to be pure; `can` then matches `send` for the same input.
   */
  can(event: Evt): boolean;
  /**
   * Call `listener` with the committed snapshot after every event that fired
   * a transition (`changed === true`), after middleware and effects and before
   * `'transition'` listeners. A listener removed during a notification round
   * is skipped for the rest of it; one added waits for the next event.
   * Throws `InvalidDefinitionError` if `listener` is not a function. Returns
   * an unsubscribe function (a no-op after `dispose()`).
   */
  subscribe(listener: (snap: Snapshot<Ctx, States>) => void): () => void;
  /**
   * EventTarget-like typed listener API. Returns an unsubscribe function.
   * `options.signal` removes the listener when aborted; `options.once`
   * removes the listener before its first invocation. A listener removed
   * while an event is being dispatched (by its unsubscribe, `once`, its
   * signal, or `dispose()`) is skipped for the rest of that dispatch; one
   * added waits for the next event. Throws `InvalidDefinitionError` for an
   * unknown event `type` or a non-function `listener`. After `dispose()`,
   * `on()` is a no-op and returns a no-op unsubscribe.
   */
  on<K extends keyof RuntimeEventMap<Ctx, Evt, States>>(
    type: K,
    listener: (payload: RuntimeEventMap<Ctx, Evt, States>[K]) => void,
    options?: { signal?: AbortSignal; once?: boolean },
  ): () => void;
  /**
   * Re-initialise the runtime to the definition's initial snapshot. Does NOT
   * run entry actions (reset = re-birth, not "transition into initial"); the
   * current sub-machine child is always replaced. Notifies subscribers,
   * middleware (`changed: true`) and `'transition'` listeners whenever the
   * value, status, or context reference differs from the initial snapshot.
   * Throws RuntimeDisposedError if disposed. If an `event` is supplied (an
   * object with a string `type`, else `InvalidDefinitionError`), middleware
   * sees it as the trigger; otherwise a sentinel
   * `{ type: "@@aifsmjs/RESET" }` is synthesised. Run-to-completion like
   * `send()`: a nested call is queued.
   */
  reset(event?: Evt): Snapshot<Ctx, States>;
  /**
   * Tear down: abort the internal AbortController (effect handlers see signal
   * fire), clear listeners, and mark this runtime as disposed. Subsequent
   * send()/reset() calls throw RuntimeDisposedError. Idempotent and never
   * throws. Never queued: called during a dispatch it runs at once, drops any
   * queued send()/reset() calls, and the outer call returns the last
   * committed snapshot.
   */
  dispose(): void;
  /**
   * True after `dispose()` has been called.
   */
  readonly disposed: boolean;
  /**
   * AbortSignal scoped to this runtime's lifetime. Fires once on dispose().
   * Threaded to every EffectHandler invocation; external integrations
   * (e.g. component teardown) can also attach `signal.addEventListener("abort", ...)`.
   */
  readonly signal: AbortSignal;
  /**
   * @since 0.3.0
   *
   * Returns the currently active sub-Runtime for the current parent state,
   * or undefined if:
   *   - the current state has no `sub` definition, OR
   *   - the previous child's `dispose()` threw during a transition
   *     (SubMachineError phase "dispose"; the parent stays in its state and
   *     has no child until the next entry or reset to a state with a sub), OR
   *   - the parent runtime has been disposed.
   *
   * When a transition's new child fails to initialise (SubMachineError phase
   * "init"), the previous child is left untouched and is still returned. A
   * child that fails to initialise at `createRuntime` bootstrap makes
   * `createRuntime` itself throw, so there is no runtime to ask.
   *
   * The returned Runtime is typed at the loosest sub-machine signature.
   * Caller casts to the concrete sub type.
   *
   * The handle can refer to an externally disposed child. On entry or re-entry
   * into a state with `sub`, including an external self-transition or a reset
   * to that state, the parent constructs a fresh sub-Runtime. Previous sub-Runtime
   * references held by the caller are stale and MUST NOT be used (disposed).
   */
  subRuntime(): Runtime<unknown, { type: string }, string> | undefined;
  /**
   * Semantic sugar for `runtime.on('transition', handler, opts)`. Returns
   * the same unsubscribe function. Sharing the same listener Set with
   * `on('transition', ...)` means registration order determines invocation
   * order across both APIs.
   *
   * @since 0.3.0
   */
  onTransition(
    handler: (payload: RuntimeTransitionEvent<Ctx, Evt, States>) => void,
    options?: { signal?: AbortSignal; once?: boolean },
  ): () => void;
}

/**
 * By default the runtime runs no middleware and dispatches effects. Disabling dispatch still
 * exposes recorded effects to middleware and transition listeners.
 */
export type RuntimeOptions<Ctx, Evt, States extends string> = Readonly<{
  /** Runs in array order as each function calls `next()`. */
  middleware?: readonly Middleware<Ctx, Evt, States>[];
  /**
   * If false, do not dispatch effects through the effect handler map.
   * Useful for replay / dry-run modes. Defaults to true.
   */
  dispatchEffects?: boolean;
}>;
