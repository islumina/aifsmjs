import type { Middleware, MiddlewareContext } from "../fsm/types.js";

export type { Middleware, MiddlewareContext } from "../fsm/types.js";

/**
 * Log every transition that changed the snapshot. Default formatter:
 *   "[EVENT_TYPE] oldState → newState"
 *
 * Pass a custom `out` callback to integrate with structured logging.
 */
export function logger<Ctx, Evt extends { type: string }, States extends string>(
  out: (line: string, ctx: MiddlewareContext<Ctx, Evt, States>) => void = (l) => console.log(l),
): Middleware<Ctx, Evt, States> {
  return (mw, next) => {
    next();
    if (mw.changed) {
      out(`[${mw.event.type}] ${mw.prev.value} → ${mw.next.value}`, mw);
    }
  };
}

/**
 * On change, `persist()` calls `setItem` after downstream middleware with the configured key
 * and the committed snapshot as JSON. Write errors propagate after commit.
 */
export type StorageLike = {
  setItem(key: string, value: string): void;
};

/**
 * Persist the latest snapshot to a storage-like sink on every change.
 * The snapshot is stored with `JSON.stringify`, so keep the context to plain JSON values. A `Map`
 * or `Set` becomes `{}`, a `Date` a string, and `NaN` or `Infinity` `null`. Functions and
 * `undefined` fields are dropped. A `BigInt` or a cycle throws `TypeError` after the commit.
 *
 * For replay, pair this with `aifsmjs/replay` and an event log of your own
 * choosing — this middleware only persists the latest snapshot.
 */
export function persist<Ctx, Evt extends { type: string }, States extends string>(opts: {
  key: string;
  storage: StorageLike;
}): Middleware<Ctx, Evt, States> {
  return (mw, next) => {
    next();
    if (mw.changed) {
      opts.storage.setItem(opts.key, JSON.stringify(mw.next));
    }
  };
}

/**
 * The recorder includes unchanged sends and resets. It freezes a shallow event copy, so nested
 * payloads remain shared. Map every reset to `{ type: RESET_EVENT_TYPE }` for replay.
 */
export type RecordedEntry<Ctx, Evt, States extends string> = Readonly<{
  kind: MiddlewareContext<Ctx, Evt, States>["kind"];
  event: MiddlewareContext<Ctx, Evt, States>["event"];
  prev: MiddlewareContext<Ctx, Evt, States>["prev"];
  next: MiddlewareContext<Ctx, Evt, States>["next"];
  changed: boolean;
}>;

/**
 * Record each operation with a frozen shallow copy of its event.
 * The copy includes the event type and own enumerable payload fields.
 * For replay, map entries with `kind === "reset"` to `{ type: RESET_EVENT_TYPE }`
 * and sends to `entry.event`. An explicit `reset(event)` records the supplied event.
 */
export function recorder<Ctx, Evt extends { type: string }, States extends string>(
  sink: RecordedEntry<Ctx, Evt, States>[],
): Middleware<Ctx, Evt, States> {
  return (mw, next) => {
    next();
    const event = { ...mw.event };
    if (!Object.hasOwn(event, "type")) event.type = mw.event.type;
    sink.push({
      kind: mw.kind,
      event: Object.freeze(event),
      prev: mw.prev,
      next: mw.next,
      changed: mw.changed,
    });
  };
}
