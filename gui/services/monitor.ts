import { buildTree } from "./tree.ts"
import { fromHost, httpError, snapshot, usage, validId } from "./session.ts"
import type { Agent, State, Tree } from "../types.ts"

const outcomes: Record<string, State> = {
  "session.execution.started": "running",
  "session.execution.succeeded": "completed",
  "session.execution.failed": "failed",
  "session.execution.interrupted": "cancelled",
}

export function monitor(ctx: WindowContext, scheduler: TaskLibrary, redraw: () => void) {
  const sessions = ctx.GetService("Sessions")
  const server = ctx.GetService("Server")
  const layout = ctx.GetService("Layout")
  const connections: Connection[] = []
  let selected = ""
  let owner = ""
  let tree: Tree | undefined
  const records = new Map<string, Agent>()
  let epoch = 0
  let connected = server.IsLive()
  let syncing = false
  let refreshJob: TaskHandle | undefined
  let tick: TaskHandle | undefined
  let batch: TaskHandle | undefined
  const dirty = new Set<string>()
  let partial = false
  let request: TaskHandle | undefined
  const changedDuringFetch = new Set<string>()
  const updatedUsage = new Set<string>()

  function visible() {
    return !!selected && layout.PanelState("monitor", selected) === "visible"
  }

  function stop() {
    epoch++
    selected = ""
    records.clear()
    tree = undefined
    dirty.clear()
    changedDuringFetch.clear()
    updatedUsage.clear()
    for (const job of [batch, tick, refreshJob, request]) job?.cancel()
    batch = tick = refreshJob = request = undefined
    syncing = false
    partial = false
  }

  function needsClock() {
    const running = (a: Agent) => !!a.start && !a.end && ["running", "approval", "input"].includes(a.state)
    return tree && connected && (running(tree.root) || tree.rows.some(running))
  }

  function rebuild() {
    tree = buildTree(Array.from(records.values()), selected)
    if (!tree) return
    tree.partial = tree.partial || partial
    if (!tick && needsClock()) tick = scheduler.delay(1, clock)
  }

  function clock() {
    tick = undefined
    if (!visible()) return stop()
    if (needsClock()) {
      redraw()
      tick = scheduler.delay(1, clock)
    }
  }

  function mark(id: string) {
    dirty.add(id)
    if (batch) return
    batch = scheduler.delay(0.09, () => {
      batch = undefined
      if (!visible()) return stop()
      for (const key of dirty) {
        const host = sessions.Get(key, owner)
        const previous = records.get(key)
        if (host && previous) {
          const next = fromHost(host, previous)
          if ((previous.state === "approval" || previous.state === "input") &&
              host.status !== "waiting-question" && host.status !== "waiting-permission") {
            next.state = host.busy ? "running" : "unknown"
          }
          records.set(key, next)
        }
      }
      dirty.clear()
      rebuild()
      redraw()
    })
  }

  function refresh(deep = false) {
    if (!selected) return
    if (!connected) {
      const id = selected
      stop()
      select(id)
      redraw()
      return
    }
    const token = ++epoch
    refreshJob?.cancel()
    refreshJob = undefined
    request?.cancel()
    changedDuringFetch.clear()
    updatedUsage.clear()
    syncing = true
    const parents = new Set<string>()
    for (const row of records.values()) if (row.parent) parents.add(row.parent)
    request = scheduler.defer(async () => {
      const current = () => token === epoch && connected && visible()
      try {
        const result = await snapshot(selected, parents, async path => {
          if (!current()) throw new Error("Inactive")
          const res = await server.RequestAsync("GET", path, undefined, { server: owner, timeout: 6 })
          if (!res.ok || !current()) throw new Error("Unavailable")
          return res.json
        }, deep)
        if (!current()) return
        for (const [id, info] of result.found) {
          const prev = records.get(id)
          if (changedDuringFetch.has(id)) continue
          if (prev && updatedUsage.has(id)) {
            info.input = prev.input
            info.output = prev.output
            info.total = prev.total
            info.cost = prev.cost
          }
          const host = sessions.Get(id, owner)
          if (prev?.state === "failed" && info.state === "failed") info.error = prev.error
          records.set(id, host ? fromHost(host, info) : info)
        }
        partial = result.partial
        if (deep && !partial) {
          for (const id of records.keys()) {
            if (!result.found.has(id) && !changedDuringFetch.has(id)) records.delete(id)
          }
        }
      } catch {
        if (token === epoch) partial = true
      } finally {
        if (token === epoch) {
          request = undefined
          syncing = false
          changedDuringFetch.clear()
          updatedUsage.clear()
          rebuild()
          redraw()
        }
      }
    })
  }

  function scheduleRefresh() {
    if (!refreshJob && connected) {
      refreshJob = scheduler.delay(0.35, () => {
        refreshJob = undefined
        if (!visible()) return stop()
        if (syncing) scheduleRefresh()
        else refresh()
      })
    }
  }

  function select(id: string) {
    const focus = sessions.Get(id)
    if (!focus) { stop(); return }
    if (selected === id && owner === focus.serverId) return
    stop()
    selected = id
    owner = focus.serverId
    connected = server.IsLive()
    // One pass on entry only. Drop metadata from unrelated families immediately.
    const all = sessions.List({ server: owner }).filter(s => s.serverId === owner).map(s => fromHost(s))
    if (!all.some(a => a.id === id)) all.push(fromHost(focus))
    const family = buildTree(all, id)
    if (family) {
      records.set(family.root.id, family.root)
      for (const row of family.rows) records.set(row.id, row)
    }
    rebuild()
    if (connected) refresh()
  }

  function receive(event: ServerEvent) {
    if (!selected || owner !== event.serverId) return
    const data = event.data
    const id = data?.sessionID
    if (!validId(id)) return
    const current = records.get(id)
    if (event.type === "session.created" && !current && records.has(data.parentID)) {
      records.set(id, { id, parent: data.parentID, title: typeof data.title === "string" ? data.title.slice(0, 512) : id, state: "unknown" })
      scheduleRefresh()
    } else if (!current) return
    else if (event.type === "session.deleted") {
      records.delete(id)
    } else if (event.type === "session.usage.updated") {
      const update = usage(data)
      if (update.total === undefined) return
      if (update.total === current.total && update.input === current.input &&
          update.output === current.output && update.cost === current.cost) return
      if (syncing) updatedUsage.add(id)
      records.set(id, { ...current, ...update })
    } else {
      const state = outcomes[event.type]
      if (!state || (state === "cancelled" && data.reason === "shutdown")) return
      const error = state === "failed" ? httpError(data.error?.status) : undefined
      if (state === current.state && (state !== "failed" || current.error === error)) return
      records.set(id, { ...current, state, error, start: state === "running" ? undefined : current.start, end: undefined })
      scheduleRefresh()
    }
    if (syncing && event.type !== "session.usage.updated") changedDuringFetch.add(id)
    mark(id)
  }

  for (const type of ["session.created", "session.deleted", "session.execution.", "session.usage.updated"]) {
    connections.push(server.OnEvent(type).Connect(receive))
  }
  connections.push(sessions.Changed.Connect(s => {
    if (!selected || s.serverId !== owner) return
    if (!records.has(s.id)) {
      if (!s.parentId || !records.has(s.parentId)) return
      records.set(s.id, fromHost(s))
      if (syncing) changedDuringFetch.add(s.id)
      scheduleRefresh()
    }
    mark(s.id)
  }))
  connections.push(server.Connected.Connect(live => {
    if (connected === live) return
    connected = live
    if (!selected) return
    if (live) scheduleRefresh()
    else {
      epoch++
      request?.cancel()
      refreshJob?.cancel()
      tick?.cancel()
      tick = request = refreshJob = undefined
      syncing = false
      partial = true
      rebuild()
    }
    redraw()
  }))
  connections.push(sessions.RoutedChanged.Connect(s => {
    if (selected && (s?.id !== selected || s?.serverId !== owner)) { stop(); redraw() }
  }))
  ctx.Disposing.Connect(() => {
    stop()
    for (const c of connections) c.Disconnect()
  })

  return {
    select, stop, refresh,
    current: () => ({ tree, syncing, live: connected, owner, selected }),
  }
}
