import type { Agent, Preferences, Row, Tree } from "../types.ts"

function isActive(agent: Agent): boolean {
  return agent.state === "running" || agent.state === "approval" || agent.state === "input"
}

function compareSiblings(a: Agent, b: Agent): number {
  const activityOrder = Number(isActive(b)) - Number(isActive(a))
  if (activityOrder !== 0) return activityOrder

  const aStart = a.start !== undefined && Number.isFinite(a.start) ? a.start : Infinity
  const bStart = b.start !== undefined && Number.isFinite(b.start) ? b.start : Infinity
  if (aStart !== bStart) return aStart < bStart ? -1 : 1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

export function buildTree(agents: Agent[], selected: string): Tree | undefined {
  const byId = new Map<string, Agent>()
  const duplicates = new Set<string>()
  for (const agent of agents) {
    if (!agent || typeof agent.id !== "string" || !agent.id) continue
    if (byId.has(agent.id)) {
      duplicates.add(agent.id)
      continue
    }
    byId.set(agent.id, agent)
  }

  const selectedAgent = byId.get(selected)
  if (!selectedAgent) return undefined

  let root = selectedAgent
  let partial = false
  const lineage: Agent[] = []
  const positions = new Map<string, number>()
  while (root.parent) {
    positions.set(root.id, lineage.length)
    lineage.push(root)
    const parent = byId.get(root.parent)
    if (!parent) {
      partial = true
      break
    }
    const cycleStart = positions.get(parent.id)
    if (cycleStart !== undefined) {
      partial = true
      // Use the same root for every selection in this cyclic family.
      root = parent
      for (let i = cycleStart + 1; i < lineage.length; i++) {
        if (lineage[i].id < root.id) root = lineage[i]
      }
      break
    }
    root = parent
  }

  const children = new Map<string, Agent[]>()
  for (const agent of byId.values()) {
    if (agent.id === root.id || !agent.parent) continue
    const siblings = children.get(agent.parent)
    if (siblings) siblings.push(agent)
    else children.set(agent.parent, [agent])
  }

  const rows: Row[] = []
  const pending: { agent: Agent; depth: number }[] = [{ agent: root, depth: -1 }]
  while (pending.length > 0) {
    const next = pending.pop()
    if (!next) break
    const { agent, depth } = next
    const descendants = children.get(agent.id)
    if (duplicates.has(agent.id)) partial = true
    if (depth >= 0) rows.push({ ...agent, depth, branches: descendants?.length ?? 0 })
    if (!descendants) continue

    descendants.sort(compareSiblings)
    for (let i = descendants.length - 1; i >= 0; i--) {
      pending.push({ agent: descendants[i], depth: depth + 1 })
    }
  }

  return { root, rows, partial }
}

export function visibleRows(tree: Tree, collapsed: Set<string>, prefs: Preferences): Row[] {
  const query = prefs.query.trim().toLowerCase()
  const revealMatches = query.length > 0 || prefs.filter !== "all"
  const included = new Set<string>()

  if (revealMatches || prefs.hideDone) {
    // Preorder puts parents before children, so mark the matching paths from the end.
    for (let i = tree.rows.length - 1; i >= 0; i--) {
      const row = tree.rows[i]
      const matches = (!prefs.hideDone || row.state !== "completed") &&
        (prefs.filter === "all" || prefs.filter === row.state) &&
        (!query || [row.title, row.id, row.provider, row.model, row.variant].some(
          value => typeof value === "string" && value.toLowerCase().includes(query),
        ))
      if (!matches && !included.has(row.id)) continue
      included.add(row.id)
      if (row.parent) included.add(row.parent)
    }
  }

  const rows: Row[] = []
  let collapsedDepth = Infinity
  for (const row of tree.rows) {
    if (row.depth > collapsedDepth) continue
    collapsedDepth = Infinity
    if ((revealMatches || prefs.hideDone) && !included.has(row.id)) continue
    rows.push(row)
    if (!revealMatches && collapsed.has(row.id)) collapsedDepth = row.depth
  }
  return rows
}
