import { createEnqueuer } from "../effects/enqueuer.js";
import { evalGuard, ownValue } from "./evaluator.js";
import { normalizeTransition, normalizeTransitions } from "./resolver.js";
import { freezeSnapshot } from "./snapshot.js";
import type {
  Action,
  ActionRef,
  Effect,
  Implementations,
  MachineDef,
  Snapshot,
  StepResult,
  TransitionConfig,
  TransitionDef,
} from "./types.js";
import { mergeContext } from "./updater.js";

/** Thrown before commit when an action name has no matching implementation. */
export class UnknownActionError extends Error {
  readonly actionName: string;
  constructor(actionName: string) {
    super(`aifsmjs: action "${actionName}" not found in implementations.actions`);
    this.name = "UnknownActionError";
    this.actionName = actionName;
  }
}

/**
 * Thrown (from `step()`, and so from `send()` before anything is committed)
 * when an action returns a non-nullish primitive (`false`, `0`, `""`, ...) as
 * the patch for an object context other than an array or binary view.
 * Plain-object patches merge, and non-plain objects replace the context.
 * An `undefined` or `null` patch leaves the context unchanged.
 *
 * `actionName` is the string ref, the inline function's name, or `"<inline>"`
 * for an anonymous inline action (mirrors guard naming).
 *
 * @since 0.6.0
 */
export class InvalidActionResultError extends Error {
  readonly actionName: string;
  constructor(actionName: string, patch: unknown) {
    super(
      `aifsmjs: action "${actionName}" returned ${typeof patch}; an object context accepts only a plain-object patch (or undefined)`,
    );
    this.name = "InvalidActionResultError";
    this.actionName = actionName;
  }
}

function resolveAction<Ctx, Evt>(
  ref: ActionRef<Ctx, Evt>,
  impl: Implementations<Ctx, Evt>,
): Action<Ctx, Evt> {
  if (typeof ref === "function") return ref;
  const fn = ownValue(impl.actions, ref);
  if (!fn) throw new UnknownActionError(ref);
  return fn;
}

function runActions<Ctx, Evt>(
  refs: readonly ActionRef<Ctx, Evt>[] | undefined,
  ctx: Ctx,
  event: Evt,
  impl: Implementations<Ctx, Evt>,
  effectSink: Effect[],
): Ctx {
  if (!refs || refs.length === 0) return ctx;
  const enqueue = createEnqueuer(effectSink as { type: string; payload?: unknown }[]);
  let current = ctx;
  for (const ref of refs) {
    const fn = resolveAction(ref, impl);
    const patch = fn({ context: current, event, enqueue });
    current = mergeContext(current, patch, typeof ref === "string" ? ref : fn.name || "<inline>");
  }
  return current;
}

/**
 * The transition `event` would fire from `snapshot`: the first candidate (in
 * declaration order) with no guard or a passing guard, or `undefined` (also
 * for a final state, which never reacts). Shared by `step()` and
 * `Runtime.can()` so both resolve candidates the same way.
 */
export function chooseTransition<Ctx, Evt extends { type: string }, States extends string>(
  def: MachineDef<Ctx, Evt, States>,
  snapshot: Snapshot<Ctx, States>,
  event: Evt,
  impl: Implementations<Ctx, Evt>,
): TransitionDef<Ctx, Evt, States> | undefined {
  if (snapshot.status === "final") return undefined;
  const value = snapshot.value;
  const type = event.type;
  const state = def.states[value];
  if (!state?.on) return undefined;
  const entry = ownValue(state.on, type);
  if (entry === undefined) return undefined;
  // Avoid a singleton array without caching caller-owned definitions.
  if (!Array.isArray(entry)) {
    const t = normalizeTransition(entry as TransitionConfig<Ctx, Evt, States>);
    return t.guard == null || evalGuard(t.guard, snapshot.context, event, impl, snapshot.value)
      ? t
      : undefined;
  }
  for (const t of normalizeTransitions<Ctx, Evt, States>(entry)) {
    if (t.guard == null || evalGuard(t.guard, snapshot.context, event, impl, snapshot.value))
      return t;
  }
  return undefined;
}

const NO_EFFECTS: readonly Effect[] = Object.freeze([]);

/**
 * Internal `step()` that also reports whether the chosen transition is
 * external (has a `target`, including a same-value self-target). The runtime
 * uses it to decide the sub-machine lifecycle from the SAME guard pass that
 * produced the snapshot, so a non-idempotent guard is evaluated exactly once
 * per event. Not re-exported from the package root.
 */
export function stepWithMeta<Ctx, Evt extends { type: string }, States extends string, R>(
  def: MachineDef<Ctx, Evt, States>,
  snapshot: Snapshot<Ctx, States>,
  event: Evt,
  impl: Implementations<Ctx, Evt>,
  // Only public step() needs a frozen result. The runtime can commit directly.
  finish: (
    snapshot: Snapshot<Ctx, States>,
    effects: readonly Effect[],
    changed: boolean,
    external: boolean,
    event: Evt,
  ) => R,
): R {
  // Nothing fires for a final state (inert), an undeclared event type, or
  // when every candidate's guard fails.
  const chosen = chooseTransition(def, snapshot, event, impl);
  if (!chosen) return finish(snapshot, NO_EFFECTS, false, false, event);
  // A chosen transition implies snapshot.value is a declared state.
  const state = def.states[snapshot.value];

  const isExternal = chosen.target !== undefined;
  const nextStateValue = (chosen.target ?? snapshot.value) as States;
  const nextState = def.states[nextStateValue];

  const effectSink: Effect[] = [];
  let ctx = snapshot.context;

  if (isExternal) {
    ctx = runActions(state.exit, ctx, event, impl, effectSink);
  }
  ctx = runActions(chosen.actions, ctx, event, impl, effectSink);
  if (isExternal && nextState) {
    ctx = runActions(nextState.entry, ctx, event, impl, effectSink);
  }

  const status: "active" | "final" = nextState?.final === true ? "final" : "active";
  const nextSnapshot = freezeSnapshot({
    value: nextStateValue,
    context: ctx,
    status,
  });

  return finish(nextSnapshot, Object.freeze(effectSink.slice()), true, isExternal, event);
}

function stepResult<Ctx, States extends string>(
  snapshot: Snapshot<Ctx, States>,
  effects: readonly Effect[],
  changed: boolean,
): StepResult<Ctx, States> {
  return Object.freeze({ snapshot, effects, changed });
}

/**
 * Compute the next snapshot and collected effects from a single event.
 *
 * Order is fixed and uninterruptible:
 *   1. resolve candidate transitions for (state, event.type)
 *   2. evaluate guards in declaration order; pick the first passing one
 *   3. if external (target defined), run exit actions of the old state
 *   4. run transition.actions in declaration order
 *   5. if external, run entry actions of the new state
 *   6. return { snapshot, effects, changed }
 *
 * The function is pure: it never dispatches effects and never mutates inputs.
 * Each guard on the path is evaluated at most once.
 */
export function step<Ctx, Evt extends { type: string }, States extends string>(
  def: MachineDef<Ctx, Evt, States>,
  snapshot: Snapshot<Ctx, States>,
  event: Evt,
  impl: Implementations<Ctx, Evt>,
): StepResult<Ctx, States> {
  return stepWithMeta(def, snapshot, event, impl, stepResult);
}
