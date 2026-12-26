import { describe, expect, it } from "vitest";
import {
  createRuntime,
  defineMachine,
  type Implementations,
  UnknownGuardError,
} from "../../src/index.js";

type Evt = { type: "GO" };
type Impl = Implementations<unknown, Evt>;

const single = defineMachine<unknown, Evt, "a" | "b">({
  id: "single",
  initial: "a",
  context: {},
  states: { a: { on: { GO: { target: "b", guard: "" } } }, b: {} },
});
const list = defineMachine<unknown, Evt, "a" | "b" | "c">({
  id: "list",
  initial: "a",
  context: {},
  states: { a: { on: { GO: [{ target: "b", guard: "" }, { target: "c" }] } }, b: {}, c: {} },
});

describe("empty string as a guard name", () => {
  it("throws UnknownGuardError when no guard has that name", () => {
    for (const rt of [createRuntime(single, {}), createRuntime(list, {})]) {
      expect(() => rt.can({ type: "GO" })).toThrow(UnknownGuardError);
      expect(() => rt.send({ type: "GO" })).toThrow(UnknownGuardError);
      expect(rt.getSnapshot().value).toBe("a");
    }
  });

  it("uses the guard registered under that name", () => {
    const deny: Impl = { guards: { "": () => false } };
    const allow: Impl = { guards: { "": () => true } };
    expect(createRuntime(single, deny).send({ type: "GO" }).value).toBe("a");
    expect(createRuntime(single, allow).send({ type: "GO" }).value).toBe("b");
    expect(createRuntime(list, deny).send({ type: "GO" }).value).toBe("c");
    expect(createRuntime(list, allow).send({ type: "GO" }).value).toBe("b");
  });

  it("treats a null guard from JSON as no guard", () => {
    const def = defineMachine<unknown, Evt, "a" | "b">({
      id: "null",
      initial: "a",
      context: {},
      states: { a: { on: { GO: { target: "b", guard: null as unknown as string } } }, b: {} },
    });
    expect(createRuntime(def, {}).send({ type: "GO" }).value).toBe("b");
  });
});
