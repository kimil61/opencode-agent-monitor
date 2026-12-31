// Optional integration check. Only the installed renderer and synthetic loopback data participate.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import http from "node:http"
import { resolve, join } from "node:path"

const exe = process.argv[2]
assert(exe, "Pass the OpenCode Desktop executable as the first argument")
mkdirSync(".local", { recursive: true })
const work = mkdtempSync(resolve(".local/desktop-"))
const plugins = join(work, "plugins")
const driver = join(plugins, "zz-smoke")
const directory = join(work, "demo")
mkdirSync(directory)
mkdirSync(driver, { recursive: true })
cpSync("gui", join(plugins, "agent-monitor"), { recursive: true })
// Drive the public Layout service from a separate development plugin. No edits to the plugin under test.
writeFileSync(join(driver, "plugin.toml"), [
  'id = "zz-smoke"', 'name = "Test driver"', 'version = "1.0.0"', 'contract = "1.22"', 'entry = "init.ts"',
].join("\n"))
writeFileSync(join(driver, "init.ts"), `
  import plugin from "@opencode/plugin"
  export default plugin.defineWindow(ctx => {
    task.defer(() => ctx.GetService("Layout").OpenPanel("agent-monitor:monitor"))
  })
`)

const now = Date.now()
const time = { created: now - 900000, updated: now - 3000, active: now - 5000 }
function session(id, title, parentID, outcome, model, variant, seconds) {
  return {
    id, title, parentID, projectID: "demo", agent: "build", location: { directory },
    time: { ...time, busy: now - seconds * 1000, idle: outcome ? now - 5000 : undefined },
    model: { providerID: "example", id: model, variant }, cost: seconds * 0.00021,
    tokens: { input: seconds * 36, output: seconds * 7, reasoning: seconds * 6, cache: { read: seconds, write: 0 } },
    outcome,
  }
}

const family = [
  session("demo_root", "Prepare the next release", undefined, undefined, "Atlas", "high", 180),
  session("demo_review", "Review the migration plan", "demo_root", undefined, "Nova", "high", 88),
  session("demo_docs", "Update the guide", "demo_root", "succeeded", "Nova", "medium", 69),
  session("demo_test", "Check platform support", "demo_root", "failed", "Orion", "low", 113),
  session("demo_scan", "Inspect the dependency tree", "demo_review", undefined, "Orion", "medium", 56),
]

function fixture(name, rows, requests) {
  let stream
  let sent = false
  return http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost")
    const path = url.pathname.slice(5)
    const id = path.split("/")[1]
    const parent = url.searchParams.get("parentID")
    requests.push([path, parent])
    let result = { data: [] }
    if (path === "project") result = { data: [{ id: "demo", name: "Demo", canonical: directory, time, sandboxes: [] }] }
    if (path === "session") {
      const data = rows.filter(x => parent === null || x.parentID === (parent === "null" ? undefined : parent))
      result = { data, cursor: {} }
    }
    if (path === "info") result = { version: "2.7.0", pid: process.pid, urls: [], paths: { tmp: directory } }
    if (path === "session/active") {
      result = { data: Object.fromEntries(rows.filter(r => !r.outcome).map(r => [r.id, { type: "running" }])) }
    } else if (path.startsWith("session/") && path.split("/").length === 2) {
      result = { data: rows.find(x => x.id === id) }
    }
    if (path.endsWith("/message")) result = { data: [], cursor: {} }
    if (name === "waiting" && path === "session/demo_review/permission") {
      result = { data: [{ id: "demo_permission", sessionID: id, action: "read", resources: ["demo"] }] }
    }
    if (name === "waiting" && path === "session/demo_scan/form") {
      result = { data: [{ id: "demo_form", sessionID: id, title: "Choose a target",
        fields: [{ type: "text", name: "platform", label: "Platform" }] }] }
    }
    if (path === "config") result = { data: {} }
    if (path === "event") {
      res.writeHead(200, { "content-type": "text/event-stream" })
      stream = res
      res.write("data: " + JSON.stringify({ type: "server.connected", data: {}, id: "demo", created: Date.now() }) + "\n\n")
      return
    }
    res.writeHead(200, { "content-type": "application/json" })
    res.end(JSON.stringify(result))
    if (name === "event" && stream && !sent && parent === "demo_review") {
      sent = true
      setTimeout(() => {
        const row = rows[4]
        row.outcome = "failed"
        row.time.idle = Date.now()
        const event = {
          id: "evt_demo", type: "session.execution.failed", created: row.time.idle,
          durable: { aggregateID: row.id, seq: 2, version: 1 },
          data: { sessionID: row.id, error: { type: "example", status: 429, message: "private test error" } },
        }
        stream.write("data: " + JSON.stringify(event) + "\n\n")
      }, 18)
    }
  })
}

async function run(name, keys = [], theme = "dark") {
  const requests = []
  const rows = structuredClone(family)
  if (name === "empty") rows.splice(1)
  if (name === "many") {
    while (rows.length < 51) rows.push(session("child_" + rows.length, "Long title ".repeat(80),
      "demo_root", "interrupted", undefined, undefined, 65))
  }
  const server = fixture(name, rows, requests)
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve))
  const file = join(work, name)
  const env = { ...process.env, OPENCODE_RUNE_OTEL: "0" }
  for (const key of ["RUNE_DIRS_ROOT", "OPENCODE_CONFIG_DIR", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME"]) {
    env[key] = join(file, key)
  }
  writeFileSync(file + ".input.json", JSON.stringify(keys.map((key, index) => ({
    t: 0.8 + index * 0.8, type: "click", key,
  }))))
  const args = [
    "--app-id=dev.agentmonitor.smoke", "--live", "--server", "http://127.0.0.1:" + server.address().port,
    "--session", "demo_root", "--plugin-dir", plugins, "--snap", file + ".png", "--tree", file + ".json",
    "--script", file + ".input.json", "--at", "2.6", "--size", name === "wide" ? "1240x860" : "860x860",
    "--scale", "1", "--theme", theme,
  ]
  try {
    await new Promise((done, reject) => {
      const child = spawn(exe, args, { windowsHide: true, env, stdio: "ignore", timeout: 20000 })
      child.on("error", reject)
      child.on("exit", code => code === 0 ? done() : reject(new Error("Renderer exited with " + code)))
    })
  } finally {
    server.closeAllConnections()
    server.close()
  }
  const { elements } = JSON.parse(readFileSync(file + ".json", "utf8"))
  const panel = elements.filter(el => el.path.includes("plugin-agent-monitor-monitor"))
  const texts = panel.map(el => el.text).filter(Boolean)
  const has = text => assert(texts.includes(text), name + " missing " + text + " in " + JSON.stringify(texts))
  has("Main session")
  has("Live")
  if (name === "empty") has("No subagents found.")
  else if (name === "many") has("Completed / total 1 / 50")
  else {
    has("Completed / total 1 / 4")
    has("Tree tokens 25300")
    has("Failed")
    has(family[1].title)
    assert.equal(texts.includes(family[4].title), name !== "fold")
    if (name === "event") {
      has("HTTP 429")
      assert(!texts.includes("private test error"))
    }
    if (name === "waiting") { has("Needs approval"); has("Needs input") }
    if (name === "refresh") assert(requests.some(([, parent]) => parent === "demo_scan"))
    if (name === "settings") { has("Hide completed"); has("Includes turns on previous models.") }
    if (name === "history") { has("Latest outcome per subagent, up to 10."); assert.equal(texts.filter(t => t === family[2].title).length, 2) }
    if (name === "hide") assert(!texts.includes(family[2].title))
    if (name === "child" || name === "return") {
      const target = name === "child" ? "demo_review" : "demo_root"
      assert(elements.some(el => el.key === "js:agent-monitor:panel:monitor:" + target + ":"))
      assert(requests.some(([path]) => path === "session/demo_review/message"))
      has(family[0].title)
    }
  }
  console.log("PASS", name)
}

await run("desktop")
await run("wide", [], "light")
await run("empty")
await run("fold", ["fold"])
await run("child", ["open"])
await run("return", ["open", "return-root"])
await run("refresh", ["refresh"])
await run("settings", ["toggle-settings", "model-groups"])
await run("history", ["toggle-settings", "recent-tasks"])
await run("hide", ["toggle-settings", "hide-done"])
await run("waiting")
await run("many")
await run("event")
console.log("Local captures:", work)
