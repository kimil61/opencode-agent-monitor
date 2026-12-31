import { expect, test } from "bun:test"
import { readFileSync, readdirSync } from "node:fs"

const json = (path: string) => JSON.parse(readFileSync(path, "utf8"))

test("the package exports only a window plugin with no privileged capabilities", () => {
  const pkg = json("package.json")
  const manifest = Bun.TOML.parse(readFileSync("gui/plugin.toml", "utf8"))
  expect(pkg.exports).toEqual({ "./gui-experimental": "./gui/plugin.toml" })
  expect(manifest).toMatchObject({
    id: "agent-monitor", name: "Agent Monitor", version: pkg.version,
    entry: "init.ts", contract: "1.22", capabilities: [],
  })
  expect(manifest.app).toBeUndefined()
  expect(manifest.stores).toEqual([{ name: "hide-done" }])
})

test("locales have matching, nonempty catalogs", () => {
  const en = json("gui/locales/en.json")
  const ko = json("gui/locales/ko.json")
  expect(Object.keys(en).sort()).toEqual(Object.keys(ko).sort())
  expect([...Object.values(en), ...Object.values(ko)].every(s => typeof s === "string" && s.trim())).toBe(true)
})

test("runtime sources have only host imports, local helpers and read-only requests", () => {
  const scripts = readdirSync("gui", { recursive: true }).filter(path => String(path).endsWith(".ts"))
  const source = scripts.map(path => readFileSync("gui/" + path, "utf8")).join("\n")
  for (const [, name] of source.matchAll(/from\s+["']([^"']+)["']/g)) {
    expect(name.startsWith(".") || ["@opencode/plugin", "@opencode/ui"].includes(name)).toBe(true)
  }
  expect(source).not.toMatch(/\b(?:fetch|eval|require|RpcAsync|console|WebSocket)\b/)
  expect([...source.matchAll(/RequestAsync\(([^,]+),/g)].map(match => match[1])).toEqual(['"GET"'])
})
