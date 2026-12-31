import { expect, test } from "bun:test"
import { monitor } from "../gui/services/monitor.ts"

function signal() {
  const listeners = new Set<Function>()
  return {
    Connect(fn: Function) {
      listeners.add(fn)
      return { Disconnect: () => listeners.delete(fn) }
    },
    fire(value?: unknown) { for (const fn of listeners) fn(value) },
    listeners,
  }
}

// Manual clock. Advancing a turn runs each job scheduled for that turn once.
function fixture() {
  const jobs = new Map<object, { seconds: number, run: Function }>()
  function delay(seconds: number, run: Function) {
    const job = { cancel: () => jobs.delete(job) }
    jobs.set(job, { seconds, run })
    return job
  }
  async function flush(maxSeconds = 0) {
    for (const [job, { run, seconds }] of [...jobs]) {
      if (seconds > maxSeconds || !jobs.delete(job)) continue
      await run()
    }
  }
  const signals = new Map<string, ReturnType<typeof signal>>()
  const changed = signal(), routed = signal(), connected = signal(), disposing = signal()
  const host = [
    { id: "root", serverId: "local", title: "Main" },
    { id: "child", parentId: "root", serverId: "local", title: "Worker" },
    { id: "other", serverId: "local", title: "Other" },
    { id: "peer", serverId: "remote", parentId: "root", title: "Unrelated" },
  ]
  const requests: string[] = []
  let draws = 0
  const state = { visible: true, active: true, reject: false, gate: undefined as Promise<void> | undefined }
  const services = {
    Sessions: { List: () => host, Get: (id: string) => host.find(h => h.id === id), Changed: changed, RoutedChanged: routed },
    Server: {
      IsLive: () => true, Connected: connected,
      OnEvent(prefix: string) {
        const stream = signal()
        signals.set(prefix, stream)
        return stream
      },
      async RequestAsync(method: string, path: string, body: unknown, options: { server: string }) {
        expect(method).toBe("GET")
        expect(body).toBeUndefined()
        expect(options.server).toBe("local")
        requests.push(path)
        if (state.gate) await state.gate
        if (state.reject) throw new Error("Private server diagnostic")
        if (path === "/api/session/active") return { ok: true, json: { data: state.active ? { child: { type: "running" } } : {} } }
        const child = { id: "child", parentID: "root", time: { busy: 10, idle: 15 }, outcome: "succeeded" }
        const data = path.includes("?") ? (path.includes("parentID=root&") ? [child] : []) : { id: path.split("/").pop() }
        return { ok: true, json: { data } }
      },
    },
    Layout: { PanelState: () => state.visible ? "visible" : "closed" },
  }
  const ctx = { GetService: (name: keyof typeof services) => services[name], Disposing: disposing }
  const feed = monitor(ctx as any, { delay, defer: (fn: Function) => delay(0, fn) } as any, () => draws++)
  function event(type: string, data: any, serverId = "local") {
    for (const [prefix, sig] of signals) if (type.startsWith(prefix)) sig.fire({ type, data, serverId })
  }
  feed.select("root")
  return { feed, state, changed, routed, connected, disposing, signals, event, requests, jobs, flush,
    draws: () => draws, rows: () => feed.current().tree?.rows ?? [] }
}

test("coalesces duplicate notifications, does not poll and drops other servers", async () => {
  const f = fixture()
  await f.flush()
  expect(f.rows().map(r => r.id)).toEqual(["child"])
  const reads = f.requests.length
  for (let i = 0; i < 100; i++) f.changed.fire({ serverId: "local", id: "child" })
  f.event("session.execution.failed", { sessionID: "child" }, "remote")
  await f.flush(0.1)
  expect(f.draws()).toBe(2)
  expect(f.rows()[0].state).toBe("running")
  await f.flush(1)
  expect(f.requests).toHaveLength(reads)
  f.state.visible = false
  await f.flush(1)
  expect(f.jobs.size).toBe(0)
  expect(f.feed.current().tree).toBeUndefined()
})

test("late results from a previous route cannot overwrite a new root", async () => {
  const f = fixture()
  let release!: () => void
  f.state.gate = new Promise<void>(resolve => { release = resolve })
  const pending = f.flush()
  f.routed.fire({ id: "other", serverId: "local" })
  f.feed.select("other")
  f.state.gate = undefined
  await f.flush()
  release()
  await pending
  expect(f.feed.current().tree?.root.id).toBe("other")
  expect(f.rows()).toHaveLength(0)
  expect(f.feed.current().syncing).toBe(false)
})

test("an incoming failure wins a race with the initial snapshot and hides error bodies", async () => {
  const f = fixture()
  const pending = f.flush()
  for (let i = 0; i < 10; i++) f.event("session.execution.failed", {
    sessionID: "child", error: { status: 503, message: "private", response: { body: "private" } },
  })
  await pending
  await f.flush(0.1)
  expect(f.rows()[0]).toMatchObject({ state: "failed", error: "HTTP 503" })
  expect(JSON.stringify(f.rows())).not.toContain("private")
  expect(f.jobs.size).toBe(1)
  f.disposing.fire()
  expect(f.jobs.size).toBe(0)
  for (const s of [f.changed, f.routed, f.connected, ...f.signals.values()]) expect(s.listeners.size).toBe(0)
})

test("disconnect suspends timers and reconnect reconciles the latest outcome", async () => {
  const f = fixture()
  await f.flush()
  f.connected.fire(false)
  expect(f.jobs.size).toBe(0)
  expect(f.feed.current().live).toBe(false)
  expect(f.feed.current().tree?.partial).toBe(true)
  f.state.active = false
  f.connected.fire(true)
  await f.flush(0.4)
  await f.flush()
  expect(f.rows()[0].state).toBe("completed")
  expect(f.feed.current().tree?.partial).toBe(false)
})

test("creation, absolute usage snapshots, interruption, deletion and invalid events", async () => {
  const f = fixture()
  await f.flush()
  f.event("session.created", { sessionID: "nested", parentID: "child", title: "Nested" })
  f.event("session.created", { sessionID: "foreign", parentID: "other" })
  f.event("session.created", null)
  for (let i = 0; i < 2; i++) f.event("session.usage.updated", {
    sessionID: "nested", tokens: { input: 12, output: 6, reasoning: 2, cache: { read: 0, write: 0 } },
  })
  f.event("session.execution.interrupted", { sessionID: "nested", reason: "user" })
  await f.flush(0.1)
  expect(f.rows()).toHaveLength(2)
  expect(f.rows()[1]).toMatchObject({ state: "cancelled", total: 20, depth: 1 })
  f.event("session.deleted", { sessionID: "nested" })
  await f.flush(0.1)
  expect(f.rows()).toHaveLength(1)
})

test("a rejected request preserves the host tree and a manual refresh recovers", async () => {
  const f = fixture()
  f.state.reject = true
  await f.flush()
  expect(f.feed.current().tree?.partial).toBe(true)
  expect(f.rows()[0].state).toBe("unknown")
  f.state.reject = false
  f.feed.refresh(true)
  await f.flush()
  expect(f.rows()[0].state).toBe("running")
  expect(f.feed.current().tree?.partial).toBe(false)
})
