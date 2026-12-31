import { describe, expect, test } from "bun:test"
import { buildTree, visibleRows } from "../gui/services/tree.ts"
import type { Agent, Preferences } from "../gui/types.ts"

const defaults: Preferences = { hideDone: false, filter: "all", query: "", settings: false, stats: false }

function agent(id: string, overrides: Partial<Agent> = {}): Agent {
  return { id, title: id, state: "unknown", ...overrides }
}

describe("buildTree", () => {
  test("returns no tree for zero sessions or an unknown selection", () => {
    expect(buildTree([], "root")).toBeUndefined()
    expect(buildTree([agent("root")], "other")).toBeUndefined()
  })

  test("returns one session as the root with no descendant rows", () => {
    const root = agent("root")
    expect(buildTree([root], root.id)).toEqual({ root, rows: [], partial: false })
  })

  for (const size of [10, 25, 50, 1_000]) {
    test(`retains all descendants at ${size} levels and omits unrelated sessions`, () => {
      const agents = [agent("root"), agent("other"), agent("outside", { parent: "other" })]
      let parent = "root"
      for (let i = 0; i < size; i++) {
        const id = `child-${i}`
        agents.push(agent(id, { parent }))
        parent = id
      }

      const tree = buildTree(agents.reverse(), parent)!
      expect(tree.root.id).toBe("root")
      expect(tree.partial).toBe(false)
      expect(tree.rows).toHaveLength(size)
      expect(tree.rows[0]).toMatchObject({ id: "child-0", depth: 0, branches: 1 })
      expect(tree.rows[size - 1]).toMatchObject({ id: parent, depth: size - 1, branches: 0 })
      expect(visibleRows(tree, new Set(), { ...defaults, query: parent })).toHaveLength(size)
    })
  }

  test("prioritizes live siblings, sorts ties deterministically, and preserves branches", () => {
    const agents = [
      agent("root"),
      agent("z-wait", { parent: "root", state: "approval", start: 20 }),
      agent("a-run", { parent: "root", state: "running", start: 20 }),
      agent("early-input", { parent: "root", state: "input", start: 10 }),
      agent("done", { parent: "root", state: "completed", start: 0 }),
      agent("outside-branch", { parent: "root" }),
      agent("nested", { parent: "early-input", state: "failed" }),
      agent("nested-later", { parent: "early-input", state: "failed", start: NaN }),
      agent("grandchild", { parent: "nested", state: "running" }),
    ]
    const expected = ["early-input", "nested", "grandchild", "nested-later", "a-run", "z-wait", "done", "outside-branch"]
    const tree = buildTree(agents, "grandchild")!
    expect(tree.rows.map(row => row.id)).toEqual(expected)
    expect(tree.rows.map(row => [row.depth, row.branches])).toEqual([
      [0, 2], [1, 1], [2, 0], [1, 0], [0, 0], [0, 0], [0, 0], [0, 0],
    ])
    expect(buildTree([...agents].reverse(), "a-run")?.rows.map(row => row.id)).toEqual(expected)
  })

  test("keeps the known branch when a parent is missing and ignores duplicate edges", () => {
    const agents = [
      agent(""),
      agent("orphan", { parent: "missing" }),
      agent("child", { parent: "orphan" }),
      agent("child", { parent: "child" }),
      agent("other-orphan", { parent: "missing" }),
    ]
    const tree = buildTree(agents, "child")!
    expect(tree.root.id).toBe("orphan")
    expect(tree.partial).toBe(true)
    expect(tree.rows.map(row => row.id)).toEqual(["child"])
  })

  test("marks duplicate IDs in the visible family as partial", () => {
    const root = agent("root")
    const child = agent("child", { parent: "root" })
    expect(buildTree([root, child, { ...child }], "root")).toMatchObject({ partial: true, rows: [{ id: "child" }] })
  })

  test("uses the same finite tree for any selection within a cycle", () => {
    const agents = [
      agent("b", { parent: "c" }),
      agent("a", { parent: "b" }),
      agent("c", { parent: "a" }),
      agent("child", { parent: "b" }),
      agent("self", { parent: "self" }),
    ]
    const tree = buildTree(agents, "child")!
    expect(tree.root.id).toBe("a")
    expect(tree.partial).toBe(true)
    expect(tree.rows.map(row => [row.id, row.depth])).toEqual([["c", 0], ["b", 1], ["child", 2]])
    expect(buildTree(agents, "b")).toEqual(tree)
    expect(buildTree(agents, "self")).toMatchObject({ root: { id: "self" }, rows: [], partial: true })
  })
})

describe("visibleRows", () => {
  const tree = buildTree([
    agent("root"),
    agent("parent", { parent: "root", state: "completed" }),
    agent("branch", { parent: "parent" }),
    agent("match", { parent: "branch", title: "Network Review", model: "Astra", state: "approval" }),
    agent("not-a-match", { parent: "branch", state: "input" }),
    agent("complete", { parent: "root", state: "completed" }),
  ], "root")!

  test("collapsing a row hides only its descendants", () => {
    const collapsed = new Set(["parent"])
    expect(visibleRows(tree, collapsed, defaults).map(row => row.id)).toEqual(["complete", "parent"])
  })

  test("search reveals a matching descendant and keeps every ancestor without clearing collapse", () => {
    const collapsed = new Set(["parent", "branch"])
    for (const query of ["  NETWORK ", "astra"]) {
      expect(visibleRows(tree, collapsed, { ...defaults, query }).map(row => row.id)).toEqual(["parent", "branch", "match"])
    }
    expect(visibleRows(tree, collapsed, { ...defaults, query: "missing" })).toEqual([])
    expect(visibleRows(tree, collapsed, defaults).map(row => row.id)).toEqual(["complete", "parent"])
  })

  test("status filtering preserves ancestry and combines with search", () => {
    const collapsed = new Set(["parent"])
    expect(visibleRows(tree, collapsed, { ...defaults, filter: "approval" }).map(row => row.id)).toEqual(["parent", "branch", "match"])
    expect(visibleRows(tree, collapsed, { ...defaults, filter: "input", query: "network" })).toEqual([])
  })

  test("hide done keeps completed parents needed for visible children", () => {
    const prefs = { ...defaults, hideDone: true }
    expect(visibleRows(tree, new Set(), prefs).map(row => row.id)).toEqual(["parent", "branch", "match", "not-a-match"])
    expect(visibleRows(tree, new Set(["parent"]), prefs).map(row => row.id)).toEqual(["parent"])
  })
})
