/**
 * Call `cancel()` to suppress a pending callback. It does nothing if the timer has
 * fired or already been cancelled or aborted. Errors from an injected clear function propagate.
 */
export type AfterHandle = Readonly<{
  cancel(): void;
}>;

/**
 * Receives a callback and a delay capped at 2,147,483,647 milliseconds. Return a handle for
 * the matching clear function.
 */
export type SetTimeoutFn = (fn: () => void, ms: number) => unknown;
/**
 * Receives the handle returned by the timer. An undefined handle skips this call but
 * cancellation still suppresses delivery.
 */
export type ClearTimeoutFn = (handle: unknown) => void;

/**
 * Each defined option overrides the scheduler default for that call. With an already aborted
 * signal, valid calls return an inert handle without scheduling.
 */
export type AfterOptions = Readonly<{
  /**
   * If supplied and aborted, the callback never runs and any pending timer is
   * cleared. Aborting after fire is a no-op.
   */
  signal?: AbortSignal;
  /**
   * Override `setTimeout` (testing, SSR, custom loops). Defaults to globalThis.
   */
  setTimeout?: SetTimeoutFn;
  /**
   * Override `clearTimeout`. Must match the `setTimeout` you injected.
   */
  clearTimeout?: ClearTimeoutFn;
}>;

const NOOP: AfterHandle = Object.freeze({ cancel: () => {} });

// Largest delay setTimeout honours (2^31-1 ms, about 24.8 days); hosts treat
// anything larger as ~1 ms. Every delay handed to setTimeout goes through
// clampDelay (ai*js timer rule; no timer chaining).
const MAX_DELAY = 2_147_483_647;
const clampDelay = (ms: number): number => Math.min(ms, MAX_DELAY);

// Argument validation shared by after() and createScheduler().after(), run
// before any side effect. aifsmjs/timer exports no error class, so misuse is
// a prefixed built-in RangeError / TypeError.
function checkArgs(ms: unknown, fn: unknown): void {
  if (!Number.isFinite(ms) || (ms as number) < 0) {
    throw new RangeError("aifsmjs: after() ms must be a finite number >= 0");
  }
  if (typeof fn !== "function") throw new TypeError("aifsmjs: after() fn must be a function");
}

// During rollback or a delayed abort, a secondary cleanup error must not
// replace the original error or turn an already-cancelled timer into a throw.
function attemptCleanup(cleanup: () => void): void {
  try {
    cleanup();
  } catch {
    // The timer no longer delivers its callback.
  }
}

function resolveTimers(opts: AfterOptions | undefined): {
  st: SetTimeoutFn;
  ct: ClearTimeoutFn;
} {
  return {
    st: opts?.setTimeout ?? ((fn, ms) => globalThis.setTimeout(fn, ms)),
    ct: opts?.clearTimeout ?? ((h) => globalThis.clearTimeout(h as number)),
  };
}

/**
 * Schedule `fn` to run after `ms` milliseconds. Returns a handle whose
 * `cancel()` clears the pending timer. Optional `signal` aborts the timer when
 * triggered. Aborting after the callback fires is a no-op.
 *
 * `ms` must be a finite number >= 0 (`NaN`, `Infinity`, negatives and
 * non-numbers throw `RangeError`) and `fn` a function (`TypeError`); both are
 * checked before anything else, including an already-aborted `signal`. A
 * finite `ms` above 2^31-1 (about 24.8 days) is clamped to 2^31-1 when handed
 * to `setTimeout`. To mean "never", do not schedule.
 *
 * The abort listener is registered with `{ once: true }` as a baseline, but
 * `{ once: true }` alone does NOT prevent listener accumulation when the same
 * signal is reused across many timers: it only removes the listener when the
 * signal aborts, not when the timer fires normally or `cancel()` is called.
 * We therefore explicitly call `signal.removeEventListener("abort", cancel)`
 * inside the fire callback and at the end of `cancel()` so that a shared,
 * long-lived signal never accumulates dead listeners across timer reuse.
 */
export function after(ms: number, fn: () => void, opts?: AfterOptions): AfterHandle {
  checkArgs(ms, fn);
  const signal = opts?.signal;
  if (signal?.aborted) return NOOP;

  const { st, ct } = resolveTimers(opts);
  let fired = false;
  let cancelled = false;
  // `cancel` and the timer handle reference each other. A const cell holds the
  // handle so `cancel` can be defined BEFORE `st(...)` runs (letting a custom
  // `st` that fires its callback synchronously reference `cancel` without
  // hitting the temporal-dead-zone) while still being able to clear the handle
  // assigned afterwards. A synchronous fire sets `fired=true`, so cancel() never
  // reads the still-unset handle in that path.
  const timer: { handle?: ReturnType<typeof st> } = {};

  // Detach the abort listener so a reused signal does not accumulate dead
  // closures after this timer is cancelled.
  const detachAbort = () => {
    if (signal !== undefined) signal.removeEventListener("abort", cancel);
  };

  const cancel = () => {
    if (fired || cancelled) return;
    cancelled = true;
    try {
      if (timer.handle !== undefined) ct(timer.handle);
    } catch (error) {
      attemptCleanup(detachAbort);
      throw error;
    }
    detachAbort();
  };

  // Attach BEFORE scheduling `st(...)` so a malformed signal whose
  // `addEventListener` throws never leaves an orphaned pending timer behind.
  // If `st(...)` fires synchronously inline, its fire callback detaches `cancel`
  // via `removeEventListener` immediately.
  if (signal !== undefined) {
    signal.addEventListener("abort", cancel, { once: true });
  }

  try {
    timer.handle = st(() => {
      fired = true;
      /* v8 ignore next — defensive race guard: cancel() sets cancelled=true and clears the timer, but if a custom setTimeout fires after clear, this short-circuits fn(). */
      if (cancelled) return;
      // Detach the abort listener now that the timer has fired — the listener
      // will never be invoked and must not accumulate on a reused signal.
      detachAbort();
      fn();
    }, clampDelay(ms));
  } catch (error) {
    attemptCleanup(cancel);
    throw error;
  }

  // A custom setTimeout may abort the signal before returning its handle.
  if (cancelled && !fired && timer.handle !== undefined) {
    attemptCleanup(() => ct(timer.handle));
  }
  return Object.freeze({ cancel });
}

/**
 * Tracks pending timers independently of the runtime. Pass the runtime signal to cancel them
 * on disposal.
 */
export type Scheduler = Readonly<{
  /**
   * Schedules in milliseconds. A negative or non-finite delay throws `RangeError`, and a
   * non-function callback throws `TypeError`.
   */
  after(ms: number, fn: () => void, opts?: AfterOptions): AfterHandle;
  /**
   * Cancels pending timers and leaves the scheduler usable. A cancellation error stops the loop.
   */
  cancelAll(): void;
  /**
   * Counts pending timers. Each timer leaves the count before its callback runs or on
   * cancellation.
   */
  readonly size: number;
}>;

/**
 * Build a scheduler that tracks every pending `after()` so they can be
 * cancelled together (e.g. on machine destroy). Each `after` returns a handle
 * whose `cancel()` also removes it from the tracking set.
 *
 * `defaults` are merged into every call — typically you inject `setTimeout` /
 * `clearTimeout` once at construction.
 */
export function createScheduler(defaults?: AfterOptions): Scheduler {
  const pending = new Set<AfterHandle>();

  const sched: Scheduler = {
    after(ms, fn, opts) {
      // Same validation as after(), before the aborted-signal shortcut and
      // before `pending` is touched.
      checkArgs(ms, fn);
      // Field-by-field merge with `??`: an explicitly-undefined per-call field
      // (common when forwarding optional options in JS, or in TS without
      // exactOptionalPropertyTypes) must fall back to the scheduler's default,
      // not silently win over it the way `{ ...defaults, ...opts }` would.
      // Built with `exactOptionalPropertyTypes` in mind: an option that ends
      // up undefined after the merge is left OUT of the object rather than
      // set to `undefined`, so the AfterOptions type is honoured exactly.
      const signal = opts?.signal !== undefined ? opts.signal : defaults?.signal;
      const setTimeoutFn = opts?.setTimeout ?? defaults?.setTimeout;
      const clearTimeoutFn = opts?.clearTimeout ?? defaults?.clearTimeout;
      // Signal handling is lifted to the scheduler layer: we own one abort
      // listener per timer and route it through the scheduler-level cancel so
      // the abort path also removes the handle from `pending`. The inner
      // after() therefore must NOT see the signal — otherwise it would clear
      // its timer on abort without ever touching `pending`, leaking the entry
      // (FSM-R-01, path a).
      const innerOpts: AfterOptions = {
        ...(setTimeoutFn !== undefined && { setTimeout: setTimeoutFn }),
        ...(clearTimeoutFn !== undefined && { clearTimeout: clearTimeoutFn }),
      };

      // Path b: scheduling on an already-aborted signal must not grow the Set.
      // after() returns NOOP in that case; tracking it would be a permanent
      // dead entry. Return the same NOOP without adding.
      if (signal?.aborted) return NOOP;

      // Forward-reference slot so `wrapped`/`cancel` can find the tracked
      // handle before it is constructed below.
      const slot: { ref?: AfterHandle } = {};
      let inner: AfterHandle | undefined;
      let settled = false; // true once removed from pending (fire or cancel)

      const detachAbort = () => {
        if (signal !== undefined) signal.removeEventListener("abort", onAbort);
      };

      // Single removal path shared by fire, explicit cancel, and abort.
      const settle = () => {
        if (settled) return;
        settled = true;
        if (slot.ref) pending.delete(slot.ref);
        detachAbort();
      };

      const wrapped = () => {
        if (settled) return;
        settle();
        fn();
      };

      // Scheduler-level cancel: cancel the inner timer AND drop from pending
      // AND detach the abort listener. Registered on the abort path too.
      const cancel = () => {
        try {
          inner?.cancel();
        } catch (error) {
          attemptCleanup(settle);
          throw error;
        }
        settle();
      };
      function onAbort() {
        cancel();
      }

      // Attach BEFORE scheduling `after(...)` or touching `pending` so a
      // malformed signal throws without leaking a timer or pending entry.
      // If `setTimeout` fires synchronously inside `after(...)`, `wrapped()`
      // calls `settle()` -> `detachAbort()` immediately.
      if (signal !== undefined) {
        signal.addEventListener("abort", onAbort, { once: true });
      }

      try {
        inner = after(ms, wrapped, innerOpts);
      } catch (error) {
        attemptCleanup(settle);
        throw error;
      }

      const handle: AfterHandle = Object.freeze({ cancel });
      slot.ref = handle;

      // Path c (sync-fire): a custom setTimeout may fire `wrapped` inline,
      // during the after() call above — before we reach here. In that case the
      // timer is already done; adding it now would leave a permanent dead
      // entry. Only track timers that are still live.
      // A custom setTimeout may also abort before returning its handle.
      // Finish any cancellation that had to wait for the inner handle.
      if (settled) attemptCleanup(inner.cancel);
      else pending.add(handle);

      return handle;
    },
    cancelAll() {
      for (const h of pending) h.cancel();
      pending.clear();
    },
    get size() {
      return pending.size;
    },
  };
  return sched;
}
