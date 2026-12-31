import { describe, expect, test } from "bun:test"
import { fromApi, fromHost, httpError, snapshot, usage, validId } from "../gui/services/session.ts"

const tokens = { input: 2, output: 3, reasoning: 5, cache: { read: 7, write: 11 } }
const activePath = "/api/session/active"
const pagePath = (parent: string) => "/api/session?parentID=" + parent + "&limit=50"

function host(overrides: Partial<Parameters<typeof fromHost>[0]> = {}): Parameters<typeof fromHost>[0] {
  return {
    id: "agent", serverId: "local", directory: "private", title: "Agent", busy: false,
    version: 1, messagesVersion: 1, cost: 0, ...overrides,
  }
}

function mockRead(responses: Map<string, unknown>) {
  const paths: string[] = []
  return {
    paths,
    async read(path: string) {
      paths.push(path)
      if (!responses.has(path)) throw new Error("Unexpected read: " + path)
      return responses.get(path)
    },
  }
}

describe("session metadata", () => {
  test("accepts only bounded path-safe IDs and refuses malformed parents", () => {
    expect(validId("ses_A-1")).toBe(true)
    expect(validId("a".repeat(256))).toBe(true)
    for (const id of ["", "a".repeat(257), "../escape", "a?b", "a%2Fb", "a\\b", 42, null, {}]) {
      expect(validId(id)).toBe(false)
      expect(fromApi({ id }, false)).toBeUndefined()
    }
    expect(fromApi({ id: "agent", parentID: "../escape" }, false)).toBeUndefined()
    expect(fromApi(null, false)).toBeUndefined()
  })

  test("keeps only display fields and bounds text from the server", () => {
    const longTitle = "t".repeat(2_048)
    const agent = fromApi({
      id: "agent", parentID: "root", title: longTitle,
      model: { id: "model", providerID: "provider", variant: "high", credentialID: "private" },
      time: { busy: 10, idle: 20 }, outcome: "succeeded", tokens, cost: 1.25,
      messages: ["private"], permissions: ["private"], error: "private", metadata: { private: true },
    }, false)!
    expect(agent).toEqual({
      id: "agent", parent: "root", title: longTitle.slice(0, 512),
      model: "model", provider: "provider", variant: "high",
      start: 10, end: 20, state: "completed", input: 2, output: 3, total: 28, cost: 1.25,
    })
    expect(fromApi({ id: "agent", title: [], agent: "worker" }, false)?.title).toBe("worker")
    expect(fromApi({ id: "agent", title: 1, agent: "" }, false)?.title).toBe("agent")
  })

  test("uses the current active snapshot and never reuses a prior end time for a new execution", () => {
    const record = { id: "agent", outcome: "succeeded", time: { busy: 20, idle: 10 } }
    expect(fromApi(record, true)).toMatchObject({ state: "running", start: 20, end: undefined })
    expect(fromApi(record, false)).toMatchObject({ state: "unknown", start: 20, end: undefined })
    expect(fromApi({ id: "agent", outcome: "failed", time: { busy: -1, idle: NaN } }, false))
      .toMatchObject({ state: "unknown", start: undefined, end: undefined })
  })

  test("maps terminal outcomes only when the latest execution finished", () => {
    for (const [outcome, state] of [
      ["succeeded", "completed"], ["failed", "failed"], ["interrupted", "cancelled"], ["other", "unknown"],
    ]) {
      const record = { id: "agent", outcome, time: { busy: 10, idle: 10 } }
      expect(fromApi(record, false)).toMatchObject({ state, start: 10, end: 10 })
      expect(fromApi(record, true)).toMatchObject({ state: "running", end: undefined })
    }
  })

  test("uses host waiting signals, with the API taking precedence over descendant busy flags", () => {
    const api = fromApi({ id: "agent", outcome: "succeeded", time: { busy: 10, idle: 20 } }, false)
    expect(fromHost(host({ status: "busy", busy: true }), api).state).toBe("completed")
    expect(fromHost(host({ status: "busy" })).state).toBe("running")
    expect(fromHost(host({ busy: true })).state).toBe("running")
    expect(fromHost(host({ status: "waiting-permission" }), api).state).toBe("approval")
    expect(fromHost(host({ status: "waiting-question" }), api).state).toBe("input")
    expect(fromHost(host({ status: "error", lastErrorStatus: 429 })))
      .toMatchObject({ state: "failed", error: "HTTP 429" })
    expect(fromHost(host({ status: "idle", lastErrorStatus: 429 })).error).toBeUndefined()
  })

  test("counts all token categories and suppresses incomplete or invalid totals", () => {
    expect(usage({ tokens, cost: 1.25 })).toEqual({ input: 2, output: 3, total: 28, cost: 1.25 })
    expect(usage({ tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } }))
      .toMatchObject({ input: 0, output: 0, total: 0 })
    expect(usage({ tokens: { input: 3, output: 4 } }))
      .toEqual({ input: 3, output: 4, total: undefined, cost: undefined })
    expect(usage({ tokens: { ...tokens, input: Number.MAX_SAFE_INTEGER, output: 1 }, cost: -1 }).total)
      .toBeUndefined()
    expect(usage({ tokens: { ...tokens, input: -1, output: "3" }, cost: Infinity }))
      .toEqual({ input: undefined, output: undefined, total: undefined, cost: undefined })
  })

  test("keeps HTTP codes without accepting arbitrary messages or invalid codes", () => {
    expect(httpError(400)).toBe("HTTP 400")
    expect(httpError(599)).toBe("HTTP 599")
    for (const code of [0, 399, 600, 429.5, NaN, "429", "credential", null]) {
      expect(httpError(code)).toBeUndefined()
    }
  })
})

describe("session snapshot", () => {
  test("walks from the selection to its root and follows encoded cursors within the family", async () => {
    const cursor = "a+/=&"
    const { paths, read } = mockRead(new Map<string, unknown>([
      [activePath, { data: { selected: { type: "running" } } }],
      ["/api/session/selected", { data: { id: "selected", parentID: "root" } }],
      ["/api/session/root", { data: { id: "root" } }],
      [pagePath("root"), {
        data: [{ id: "selected", parentID: "root" }, { id: "other", parentID: "elsewhere" }],
        cursor: { next: cursor },
      }],
      [pagePath("root") + "&cursor=a%2B%2F%3D%26", {
        data: [{ id: "sibling", parentID: "root" }, { id: "root", parentID: "root" }],
      }],
      [pagePath("selected"), { data: [{ id: "child", parentID: "selected" }] }],
      [pagePath("sibling"), { data: [{ id: "niece", parentID: "sibling" }] }],
    ]))
    const result = await snapshot("selected", new Set(["sibling"]), read, false)
    expect(result.partial).toBe(true)
    expect([...result.found.keys()]).toEqual(["selected", "root", "sibling", "child", "niece"])
    expect(result.found.get("selected")?.state).toBe("running")
    expect(paths).toEqual([
      activePath, "/api/session/selected", "/api/session/root", pagePath("root"),
      pagePath("root") + "&cursor=a%2B%2F%3D%26", pagePath("selected"), pagePath("sibling"),
    ])
  })

  test("deep refresh explores children absent from the host's known parents", async () => {
    const { read } = mockRead(new Map<string, unknown>([
      [activePath, { data: {} }],
      ["/api/session/root", { data: { id: "root" } }],
      [pagePath("root"), { data: [{ id: "child", parentID: "root" }] }],
      [pagePath("child"), { data: [{ id: "grandchild", parentID: "child" }] }],
      [pagePath("grandchild"), { data: [] }],
    ]))
    const shallow = await snapshot("root", new Set(), read, false)
    const deep = await snapshot("root", new Set(), read, true)
    expect([...shallow.found.keys()]).toEqual(["root", "child"])
    expect([...deep.found.keys()]).toEqual(["root", "child", "grandchild"])
    expect(deep.partial).toBe(false)
  })

  test("rejects malformed active maps, wrong detail IDs, and non-array pages", async () => {
    const responses = new Map<string, unknown>([[activePath, { data: [] }]])
    const { read } = mockRead(responses)
    await expect(snapshot("root", new Set(), read, false)).rejects.toThrow("Invalid active map")
    responses.set(activePath, { data: {} })
    responses.set("/api/session/root", { data: { id: "different" } })
    await expect(snapshot("root", new Set(), read, false)).rejects.toThrow("Invalid session")
    responses.set("/api/session/root", { data: { id: "root" } })
    responses.set(pagePath("root"), { data: {} })
    await expect(snapshot("root", new Set(), read, false)).rejects.toThrow("Invalid session page")
  })

  test("stops a repeated pagination cursor and keeps the pages already read", async () => {
    const { paths, read } = mockRead(new Map<string, unknown>([
      [activePath, { data: {} }],
      ["/api/session/root", { data: { id: "root" } }],
      [pagePath("root"), { data: [{ id: "a", parentID: "root" }], cursor: { next: "repeat" } }],
      [pagePath("root") + "&cursor=repeat", {
        data: [{ id: "b", parentID: "root" }], cursor: { next: "repeat" },
      }],
    ]))
    const result = await snapshot("root", new Set(), read, false)
    expect(result.partial).toBe(true)
    expect([...result.found.keys()]).toEqual(["root", "a", "b"])
    expect(paths).toHaveLength(4)
  })

  test("caps tree pagination at 64 pages and ancestry at 32 details", async () => {
    let pages = 0
    const pageLimited = await snapshot("root", new Set(), async (path) => {
      if (path === activePath) return { data: {} }
      if (path === "/api/session/root") return { data: { id: "root" } }
      pages++
      return { data: [{ id: "child-" + pages, parentID: "root" }], cursor: { next: String(pages) } }
    }, false)
    expect(pages).toBe(64)
    expect(pageLimited.found.size).toBe(65)
    expect(pageLimited.partial).toBe(true)

    let details = 0
    const ancestryLimited = await snapshot("ancestor-1", new Set(), async (path) => {
      if (path === activePath) return { data: {} }
      if (path.startsWith("/api/session?")) return { data: [] }
      details++
      return { data: { id: "ancestor-" + details, parentID: "ancestor-" + (details + 1) } }
    }, false)
    expect(details).toBe(32)
    expect(ancestryLimited.found.size).toBe(32)
    expect(ancestryLimited.partial).toBe(true)
  })
})
