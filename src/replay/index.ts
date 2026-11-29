import { step } from "../fsm/lifecycle.js";
import { initialSnapshot } from "../fsm/snapshot.js";
import {
  type Effect,
  type Implementations,
  type MachineDef,
  RESET_EVENT_TYPE,
  type ResetEvent,
  type Snapshot,
} from "../fsm/types.js";

export type ReplayResult<Ctx, States extends string> = Readonly<{
  snapshot: Snapshot<Ctx, States>;
  effects: readonly Effect[];
}>;

function isResetEvent(event: { type: string }): event is ResetEvent {
  return event.type === RESET_EVENT_TYPE;
}

/**
 * Fold an event log into a final snapshot via `step()`. Effects are collected
 * but never dispatched — this is a pure function, suitable for PBT, time
 * travel, and incident reproduction.
 *
 * Equivalent to:
 *   events.reduce((s, e) => step(def, s, e, impl).snapshot, initial)
 * but also accumulates the effects across all events.
 */
export function replay<Ctx, Evt extends { type: string }, States extends string>(
  initial: Snapshot<Ctx, States>,
  events: readonly (Evt | ResetEvent)[],
  def: MachineDef<Ctx, Evt, States>,
  impl: Implementations<Ctx, Evt>,
): ReplayResult<Ctx, States> {
  let snapshot = initial;
  const effects: Effect[] = [];
  for (const event of events) {
    if (isResetEvent(event)) {
      snapshot = initialSnapshot(def);
      continue;
    }
    const r = step(def, snapshot, event, impl);
    snapshot = r.snapshot;
    for (const eff of r.effects) effects.push(eff);
  }
  return Object.freeze({ snapshot, effects: Object.freeze(effects) });
}
