import type { Agent, State } from "../types.ts"

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.length ? value.slice(0, 512) : undefined
}

export function validId(id: unknown): id is string {
  return typeof id === "string" && id.length > 0 && id.length <= 256 && /^[a-zA-Z0-9_-]+$/.test(id)
}

function count(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

export function usage(value: any): Pick<Agent, "cost" | "input" | "output" | "total"> {
  const tokens = value?.tokens
  const input = count(tokens?.input)
  const output = count(tokens?.output)
  const reasoning = count(tokens?.reasoning)
  const read = count(tokens?.cache?.read)
  const write = count(tokens?.cache?.write)
  const total = input != null && output != null && reasoning != null && read != null && write != null
    ? count(input + output + reasoning + read + write) : undefined
  const cost = Number.isFinite(value?.cost) && value.cost > 0 ? value.cost : undefined
  return { input, output, total, cost }
}

export function httpError(code: unknown): string | undefined {
  const n = count(code)
  return n && n >= 400 && n < 600 ? "HTTP " + n : undefined
}

// Keep only display metadata. Never retain raw messages, permissions or provider errors.
export function fromApi(record: any, active: boolean): Agent | undefined {
  if (!validId(record?.id) || (record.parentID != null && !validId(record.parentID))) return
  const start = count(record.time?.busy) || undefined
  const end = count(record.time?.idle) || undefined
  // During a new turn, outcome and idle still describe the previous turn.
  let state: State = "unknown"
  if (active) state = "running"
  else if (end && (!start || end >= start)) {
    if (record.outcome === "succeeded") state = "completed"
    if (record.outcome === "failed") state = "failed"
    if (record.outcome === "interrupted") state = "cancelled"
  }
  return {
    id: record.id, parent: record.parentID, title: text(record.title) || text(record.agent) || record.id,
    model: text(record.model?.id), provider: text(record.model?.providerID),
    variant: text(record.model?.variant), start, end: active || (start && end && end < start) ? undefined : end,
    state, ...usage(record),
  }
}

export function fromHost(s: Session, api?: Agent): Agent {
  // Desktop's busy flag can include descendants. Precise execution evidence wins.
  let state: State = api?.state ?? "unknown"
  if (s.status === "waiting-permission") state = "approval"
  else if (s.status === "waiting-question") state = "input"
  else if (!api && (s.status === "busy" || s.busy)) state = "running"
  else if (!api && s.status === "error") state = "failed"
  return {
    ...api, id: s.id, parent: api?.parent || s.parentId, title: text(s.title) || api?.title || text(s.agent) || s.id,
    model: text(s.modelId) || api?.model, provider: text(s.providerId) || api?.provider,
    variant: text(s.variant) || api?.variant, state,
    error: state === "failed" ? httpError(s.lastErrorStatus) || api?.error : undefined,
  }
}

export type Read = (path: string) => Promise<any>

// Snapshot on open, reconnect or refresh only. Nested parents already visible to
// Desktop get their own page. An explicit deep refresh can also find cold branches.
export async function snapshot(selected: string, parents: Set<string>, read: Read, deep: boolean) {
  const found = new Map<string, Agent>()
  let partial = false
  const active = (await read("/api/session/active"))?.data
  if (!active || typeof active !== "object" || Array.isArray(active)) throw new Error("Invalid active map")
  const decode = (value: any) => fromApi(value, active[value?.id]?.type === "running")
  let id: string | undefined = selected
  let root = selected
  while (id) {
    if (!validId(id) || found.has(id) || found.size >= 32) { partial = true; break }
    const agent = decode((await read("/api/session/" + id))?.data)
    if (!agent || agent.id !== id) throw new Error("Invalid session")
    found.set(id, agent)
    root = id
    id = agent.parent
  }

  const queue = [root]
  const visited = new Set<string>()
  let pages = 0
  for (let i = 0; i < queue.length; i++) {
    const parent = queue[i]
    if (visited.has(parent)) continue
    visited.add(parent)
    let cursor = ""
    const cursors = new Set<string>()
    do {
      if (++pages > 64 || cursors.has(cursor)) return { found, partial: true }
      cursors.add(cursor)
      const path = "/api/session?parentID=" + parent + "&limit=50" + (cursor ? "&cursor=" + encodeURIComponent(cursor) : "")
      const page = await read(path)
      if (!Array.isArray(page?.data)) throw new Error("Invalid session page")
      for (const value of page.data) {
        const child = decode(value)
        if (!child || child.parent !== parent || child.id === parent) { partial = true; continue }
        if (deep || parents.has(child.id) || found.has(child.id)) queue.push(child.id)
        found.set(child.id, child)
      }
      cursor = typeof page.cursor?.next === "string" ? page.cursor.next : ""
    } while (cursor)
  }
  return { found, partial }
}
