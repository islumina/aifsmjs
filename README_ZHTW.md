# aifsmjs

小型 deterministic FSM 函式庫，適合可 replay 的 TypeScript/JavaScript state machine。Definition 是 plain data；guards/actions/effects 在 runtime 注入。

> **狀態：0.7.4 - 穩定 1.0 軌道核心。** Core FSM、guards、effects、inspect、replay、PBT helpers、scheduler、sub-machines 都已可用。

## 安裝

```bash
pnpm add aifsmjs
```

```ts
import { assign, createRuntime, setup } from "aifsmjs";
```

## 快速開始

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

一般情況請用 `setup<Ctx, Evt>().defineMachine()` 讓 states 自動推斷；需要完整 generic 控制時再用裸 `defineMachine<Ctx, Evt, States>()`。

## Public Surface

| Import | 用途 |
| --- | --- |
| `aifsmjs` | `setup`、`defineMachine`、`createRuntime`、`createMachine`、`step`、`assign`、snapshots、runtime/errors/types。 |
| `aifsmjs/guards` | `and`、`or`、`not`、`stateIn`。Guard 必須同步。 |
| `aifsmjs/effects` | `createEnqueuer()` 與 `runEffects()`。 |
| `aifsmjs/inspect` | Read-only middleware helpers：`logger`、`persist`、`recorder`。 |
| `aifsmjs/replay` | 純 event-log replay。 |
| `aifsmjs/pbt` | fast-check property helpers。 |
| `aifsmjs/timer` | `after()` 與 `createScheduler()`。 |

## 重播 recorder log

針對以 `recorder(log)` 收集到的紀錄，請使用相同的 definition 與 implementations 進行重播。從 `aifsmjs` 匯入 `initialSnapshot` 與 `RESET_EVENT_TYPE`，並從 `aifsmjs/replay` 匯入 `replay`。

```js
const reset = Object.freeze({ type: RESET_EVENT_TYPE });
const events = log.map((entry) => entry.kind === "reset" ? reset : entry.event);
const { snapshot } = replay(initialSnapshot(def), events, def, impl);
```

`reset(event)` 會記錄你傳入的 event。將每筆 reset 紀錄轉為該 sentinel，可讓 replay 在不執行 entry actions 或 effects 的情況下還原為 initial snapshot。Replay 為此操作保留了 `RESET_EVENT_TYPE`。

## Lifecycle Rules

- `step(def, snapshot, event, impl)` 是 pure function，回傳 `{ snapshot, effects, changed }`。
- `createRuntime()` 持有 mutable runtime state。每個 event 先 commit，再依序執行 middleware、effects、`subscribe` listeners 與 `'transition'` listeners。
- `send()`/`reset()` 採 run-to-completion：在 middleware、effect handler 或 listener 內的呼叫會排入佇列，等目前 event 的通知全部完成後，再以同樣的完整流程執行。
- Guards 與 reducers 必須同步。Thenable guards 會丟 `AsyncGuardError`。`implementations.guards` 裡找不到的 guard 名稱會丟 `UnknownGuardError`，空字串也一樣。
- Effects 是 fire-and-forget descriptors。Async rejection 會送到 runtime `"error"` channel；沒有 `"error"` listener 時會被丟棄（非 production 環境會 `console.warn`）。
- `reset()` 會回到 initial snapshot 且不執行 entry actions；只要 value、status 或 context 參照有變，就會通知 listeners。
- `dispose()` 可重複呼叫；dispose 後 `send()`/`reset()` 會丟 `RuntimeDisposedError`。
- 傳給 `defineMachine`、`createRuntime` 與 runtime 方法的參數不正確時會拋出 `InvalidDefinitionError`。例外是 `sub` 為 `null` 或 listener 的 `signal` 無效，這兩種會拋出 `TypeError`。

## 注意事項

- `persist()` 使用 `JSON.stringify`，context 請只放 JSON 能直接表示的值：`Map` 與 `Set` 會存成 `{}`，`Date` 讀回來是字串，`BigInt` 會拋出 `TypeError`。
- Middleware、同步 effect 與 subscriber 的 throw 發生在 snapshot commit 之後；可能留下已 commit 的 snapshot 但後續通知中斷，並丟棄佇列中尚未執行的 `send()`/`reset()`。
- 巢狀 `send()` 回傳的是呼叫當下已 commit 的 snapshot，而不是它自己 event 的結果。請在最外層呼叫回傳後再讀 `getSnapshot()`，或改用 subscribe。
- 輪到某個 listener 前若已將它移除，就會略過它。若在輪到它前重新加入同一個 listener，它仍可能在該輪執行。
- 使用 middleware 時，effect descriptors 及其 payload 會被深度凍結，typed array 除外。你的 event 不會被凍結，除非你把它當作 payload 傳下去。
- 對於陣列與 binary view 以外的物件 context，action 回傳 plain object 會更新欄位並保留原型，回傳陣列或類別實例則會取代整個 context。回傳 `null` 或 `undefined` 會保留原值，其他 primitive 會拋出 `InvalidActionResultError`。
- Sub-machine replacement 會先建立新 child：init failure 時舊 child 仍然有效；dispose failure 時舊 child 已被 teardown，新 child 會被捨棄。
- 若外部自行 dispose child，`subRuntime()` 仍會回傳該 child，直到 parent 將它替換。進入有 sub-machine 的狀態時會建立新的 child，包含回到同一狀態的外部轉移，以及重設到該狀態的 `reset()`。
- `setup().defineMachine()` 使用 `NoInfer`，讓 states 從 `keyof states` 推斷；請保留 exact optional property 的回歸測試。
- `after()` 遇到 `NaN`、`Infinity` 或負數延遲會丟 `RangeError`，超過 2^31-1 毫秒（約 24.8 天）的延遲會被截為 2^31-1。若要表示「永不觸發」，就不要排程。
- 不要在 guards 或 actions 內做 async I/O；請從 effects 發事件回來。

## AI Context

- 給 AI agent 的短指南：[`llms.txt`](llms.txt)
- 完整生成內容：[`llms-full.txt`](llms-full.txt)
- 穩定度契約：[`STABILITY.md`](STABILITY.md)
- 目前 review backlog：[`REVIEW.md`](REVIEW.md)
- 版本紀錄：[`CHANGELOG.md`](CHANGELOG.md)

## License

MIT
