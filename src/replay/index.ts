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

/**
 * The last parent snapshot and undispatched effects in event order. An empty log preserves the
 * input snapshot, and resets retain earlier effects.
 */
export type ReplayResult<Ctx, States extends string> = Readonly<{
  snapshot: Snapshot<Ctx, States>;
  effects: readonly Effect[];
}>;

function isResetEvent(event: { type: string }): event is ResetEvent {
  return event.type === RESET_EVENT_TYPE;
}

/**
 * Fold sends through `step()`, collecting their effects without dispatching them.
 * A reset sentinel restores `initialSnapshot(def)` without entry actions or effects.
 * When replaying a recorder log, use `entry.event` for sends and
 * `{ type: RESET_EVENT_TYPE }` for entries with `kind === "reset"`, since
 * `reset(event)` records the supplied event.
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
