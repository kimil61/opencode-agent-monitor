import ui from "@opencode/ui"
import type { Agent, Display, Preferences, Row, State } from "../types.ts"

const states: State[] = ["running", "approval", "input", "completed", "failed", "cancelled", "unknown"]

const statusStyle: Record<State, { icon: BuiltinIconName; color: SemanticToken }> = {
  running: { icon: "status-active", color: "status-success" },
  approval: { icon: "shield", color: "status-warning" },
  input: { icon: "speech-bubble", color: "status-warning" },
  completed: { icon: "circle-check", color: "status-success" },
  failed: { icon: "circle-xmark", color: "status-danger" },
  cancelled: { icon: "circle-ban-sign", color: "text-weak" },
  unknown: { icon: "help", color: "text-weak" },
}

function status(state: State, t: Display["t"]): UiNode {
  const style = statusStyle[state]
  return ui.row({ align: "center", gap: 5 }, [
    state === "approval"
      ? ui.box({ w: 16, h: 16, center: true, radius: 4, fill: "avatar-orange" }, [
          ui.icon(style.icon, { size: 12, color: "avatar-text" }),
        ])
      : ui.icon(style.icon, { size: 13, color: style.color }),
    ui.text(t("state." + state), { size: 11, weight: "medium", color: style.color, noWrap: true }),
  ])
}

function model(agent: Agent, t: Display["t"]): string {
  const name = agent.model || t("na")
  const provider = agent.provider && agent.model ? agent.provider + "/" : ""
  const variant = agent.variant ? " · " + agent.variant : ""
  return provider + name + variant
}

function elapsed(agent: Agent, d: Display): string {
  const active = agent.state === "running" || agent.state === "approval" || agent.state === "input"
  const end = agent.end ?? (active && d.live ? d.now : undefined)
  if (agent.start === undefined || end === undefined) return d.t("na")
  const ms = end - agent.start
  if (!Number.isFinite(ms) || ms < 0) return d.t("na")
  if (ms < 1000) return Math.floor(ms) + " " + d.t("duration.ms")
  const seconds = Math.floor(ms / 1000)
  if (seconds < 60) return seconds + " " + d.t("duration.s")
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return minutes + " " + d.t("duration.m") + " " + (seconds % 60) + " " + d.t("duration.s")
  return Math.floor(minutes / 60) + " " + d.t("duration.h") + " " + (minutes % 60) + " " + d.t("duration.m")
}

function reported(value: number | undefined, t: Display["t"]): string {
  if (value === undefined || !Number.isFinite(value) || value < 0) return t("na")
  return String(value)
}

function dollars(value: number | undefined, t: Display["t"]): string {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return t("na")
  return "$" + (value >= 0.000001 ? value.toFixed(6).replace(/0+$/, "").replace(/\.$/, "") : value.toExponential(2))
}

function addReported(sum: number | undefined, value: number | undefined, positive: boolean): number | undefined {
  if (sum === undefined || value === undefined || !Number.isFinite(value) || value < 0 || (positive && value === 0)) return undefined
  return sum + value
}

function metric(label: string, value: string | number, color: SemanticToken): UiNode {
  return ui.col({ grow: 1, shrink: true, minW: 0, gap: 2 }, [
    ui.text(value, { size: 17, weight: "semibold", color, tabular: true, truncate: true, help: String(value) }),
    ui.text(label, { size: 11, color: "text-weak", truncate: true, help: label }),
  ])
}

function modelGroups(d: Display): UiNode {
  // This is a grouping of sessions by their current selection. A session may
  // have used a different model in an earlier turn.
  const groups = new Map<string, number | undefined>()
  for (const a of [d.tree.root, ...d.tree.rows]) {
    const name = model(a, d.t)
    const previous = groups.has(name) ? groups.get(name) : 0
    groups.set(name, addReported(previous, a.total, false))
  }
  return ui.col({ gap: 5 }, [
    ui.text(d.t("models.note"), { size: 11, color: "text-base", wrap: true, w: "full" }),
    ...Array.from(groups, ([name, count]) => ui.row({ gap: 6, align: "center" }, [
      ui.text(name, { size: 12, grow: 1, shrink: true, minW: 0, truncate: true, help: name }),
      ui.text(reported(count, d.t), { size: 12, tabular: true }),
    ])),
  ])
}

function recentTasks(view: View, d: Display): UiNode {
  const recent = d.tree.rows.filter(row => row.end &&
    (row.state === "failed" || row.state === "completed" || row.state === "cancelled"))
    .sort((a, b) => b.end! - a.end!).slice(0, 10)
  return ui.col({ gap: 6 }, [
    ui.text(d.t(recent.length ? "history.note" : "history.empty"), { size: 11, wrap: true, w: "full" }),
    ...recent.map(row => ui.col({
      key: "recent-" + row.id, gap: 2, role: "button", focusable: true, hover: "surface-hover",
      label: row.title, onPress: view.Handler(() => d.open(row.id)),
    }, [
      ui.text(row.title, { truncate: true, size: 12, help: row.title }),
      ui.row({ align: "center", gap: 8, wrap: true }, [
        status(row.state, d.t), ui.text(d.date(row.end!), { size: 11, color: "text-weak" }),
      ]),
    ])),
  ])
}

function settings(view: View, d: Display, wide: boolean): UiNode {
  const t = d.t
  const options: { value: Preferences["filter"]; label: string }[] = [{ value: "all", label: t("filter.all") }]
  for (const state of states) options.push({ value: state, label: t("state." + state) })

  const editor = d.searchEditor
  return ui.col({ key: "settings", pad: 10, gap: 8, fill: "surface-1", border: "border-weak", radius: 8 }, [
    editor && ui.field({
      key: "search", editor, w: "full", size: "small", icon: "magnifying-glass",
      label: t("filter.search"), placeholder: t("filter.search"), clearable: d.prefs.query.length > 0,
    }),
    ui.row({ w: "full", gap: 10, align: "center", justify: "between", wrap: !wide }, [
      ui.select({
        key: "status-filter", label: t("filter.status"), value: d.prefs.filter, options,
        onChange: view.Handler(ev => {
          const value = ev.value
          if (value === "all" || (value && states.includes(value as State))) {
            d.change({ filter: value as Preferences["filter"] })
          }
        }),
      }),
      ui.checkbox({
        key: "hide-done", checked: d.prefs.hideDone, text: t("filter.hideDone"),
        onChange: view.Handler(ev => d.change({ hideDone: ev.checked ?? !d.prefs.hideDone })),
      }),
    ]),
    ui.checkbox({
      key: "model-groups", checked: d.prefs.stats, text: t("models.group"),
      onChange: view.Handler(ev => d.change({ stats: ev.checked ?? !d.prefs.stats })),
    }),
    d.prefs.stats && modelGroups(d),
    ui.checkbox({
      key: "recent-tasks", checked: !!d.prefs.history, text: t("history.show"),
      onChange: view.Handler(ev => d.change({ history: ev.checked ?? !d.prefs.history })),
    }),
    d.prefs.history && recentTasks(view, d),
  ])
}

function childRow(view: View, d: Display, row: Row, wide: boolean, revealMatches: boolean): UiNode {
  const t = d.t
  const collapsed = d.collapsed.has(row.id)
  const duration = elapsed(row, d)
  const name = row.title || t("untitled")
  const modelName = model(row, t)
  const openLabel = t("action.open") + " · " + name
  const foldLabel = t(collapsed ? "action.expand" : "action.collapse") + " · " + name

  return ui.row({ key: row.id, align: "start", gap: 3, pl: Math.min(row.depth, wide ? 10 : 5) * 17 }, [
    row.branches > 0 && !revealMatches
      ? ui.iconButton({
        key: "fold", icon: collapsed ? "chevron-right" : "chevron-down", size: "small", mt: 4,
        expanded: !collapsed, label: foldLabel, help: foldLabel, onPress: view.Handler(() => d.toggle(row.id)),
      })
      : ui.box({ w: 24, h: 26, mt: 3, center: true }, [
        ui.icon(row.depth ? "branch-out" : "minus", { size: 13, color: "icon-weak" }),
      ]),
    ui.col({
      key: "open", grow: 1, shrink: true, minW: 0, px: 7, py: 6, gap: 3, radius: 6,
      hover: "surface-hover", press: "surface-press", selected: d.selected === row.id,
      fill: d.selected === row.id ? "surface-selected" : undefined,
      focusable: true, role: "button", label: openLabel, onPress: view.Handler(() => d.open(row.id)),
    }, [
      ui.row({ gap: 8, align: "center", w: "full" }, [
        ui.text(name, { size: 13, weight: "semibold", grow: 1, shrink: true, minW: 0, truncate: true, color: "text-strong", help: name }),
        wide && status(row.state, t),
        wide && ui.text(duration, { size: 11, tabular: true, color: "text-weak", noWrap: true, help: t("elapsed") }),
      ]),
      !wide && ui.row({ gap: 8, align: "center", wrap: true }, [
        status(row.state, t),
        ui.text(duration, { size: 11, tabular: true, color: "text-weak", noWrap: true, help: t("elapsed") }),
      ]),
      ui.text(modelName, { size: 12, color: "text-base", truncate: true, help: modelName }),
      ui.row({ gap: 9, wrap: true }, [
        ui.text(t("tokens.inShort") + " " + reported(row.input, t), {
          size: 11, color: "text-weak", tabular: true, noWrap: true, help: t("tokens.input"),
        }),
        ui.text(t("tokens.outShort") + " " + reported(row.output, t), {
          size: 11, color: "text-weak", tabular: true, noWrap: true, help: t("tokens.output"),
        }),
      ]),
      row.error && ui.text(row.error, { size: 11, color: "status-danger", truncate: true, help: row.error }),
    ]),
  ])
}

export function renderPanel(view: View, props: PanelProps, d: Display): UiNode {
  const t = d.t
  const root = d.tree.root
  const wide = props.width >= 455
  const revealMatches = d.prefs.query.trim().length > 0 || d.prefs.filter !== "all"
  const inset = wide ? 16 : 10
  const name = root.title || t("untitled")
  const modelName = model(root, t)
  let running = 0
  let waiting = 0
  let completed = 0
  let treeTokens = d.tree.partial ? undefined : addReported(0, root.total, false)
  let treeCost = d.tree.partial ? undefined : addReported(0, root.cost, true)
  for (const row of d.tree.rows) {
    if (row.state === "running") running++
    else if (row.state === "approval" || row.state === "input") waiting++
    else if (row.state === "completed") completed++
    treeTokens = addReported(treeTokens, row.total, false)
    treeCost = addReported(treeCost, row.cost, true)
  }
  const total = d.tree.rows.length
  const footer = d.syncing ? "sync.refreshing" : (d.live ? "sync.live" : "sync.cached")

  return ui.col({ key: "agent-monitor", w: "full", h: "full", fill: "bg-base", clip: true }, [
    ui.row({ px: inset, py: 7, gap: 4, align: "center", fill: "bg-strong" }, [
      ui.icon("branch", { size: 15, color: "icon-base" }),
      ui.text(t("panel.title"), { role: "heading", size: 13, weight: "semibold", color: "text-strong", grow: 1, truncate: true }),
      d.selected !== root.id && ui.iconButton({
        key: "return-root", icon: "arrow-undo-down", size: "small", label: t("action.root"), help: t("action.root"),
        onPress: view.Handler(() => d.open(root.id)),
      }),
      ui.iconButton({
        key: "refresh", icon: "refresh", size: "small", label: t("action.refresh"), help: t("action.refresh"),
        disabled: d.syncing, onPress: view.Handler(() => d.refresh()),
      }),
      ui.iconButton({
        key: "toggle-settings", icon: "outline-sliders", size: "small", label: t("action.settings"), help: t("action.settings"),
        pressed: d.prefs.settings, expanded: d.prefs.settings,
        color: revealMatches || d.prefs.hideDone ? "text-interactive" : undefined,
        onPress: view.Handler(() => d.change({ settings: !d.prefs.settings })),
      }),
    ]),
    ui.divider({}),
    ui.col({ key: "contents", w: "full", grow: 1, shrink: true, minH: 0, scrollY: true, px: inset, py: 10, gap: 12 }, [
      ui.col({ key: "overview", pad: wide ? 13 : 10, gap: 9, fill: "surface-1", border: "border-weak", radius: 9 }, [
        ui.col({ gap: 3 }, [
          ui.row({ gap: 8, align: "center" }, [
            ui.text(t("main"), { size: 11, weight: "medium", color: "text-weak", grow: 1, truncate: true }),
            status(root.state, t),
          ]),
          ui.text(name, { role: "heading", size: wide ? 20 : 17, weight: "semibold", color: "text-strong", truncate: true, help: name }),
          ui.row({ gap: 8, align: "center" }, [
            ui.text(modelName, { size: 12, color: "text-base", grow: 1, shrink: true, minW: 0, truncate: true, help: modelName }),
            ui.text(elapsed(root, d), { size: 11, color: "text-weak", tabular: true, noWrap: true, help: t("elapsed") }),
          ]),
        ]),
        ui.divider({}),
        ui.row({ w: "full", gap: 8, cols: 3 }, [
          metric(t("tokens.input"), reported(root.input, t), "text-strong"),
          metric(t("tokens.output"), reported(root.output, t), "text-strong"),
          metric(t("cost"), dollars(root.cost, t), "text-strong"),
        ]),
      ]),
      d.prefs.settings && settings(view, d, wide),
      ui.col({ key: "tree", gap: 7, label: t("children") }, [
        ui.row({ align: "center", gap: 8 }, [
          ui.text(t("children"), { role: "heading", size: 13, weight: "semibold", color: "text-strong", grow: 1 }),
          ui.text(t("progress") + " " + completed + " / " + total, {
            size: 11, weight: "medium", tabular: true, color: "text-weak", noWrap: true,
          }),
        ]),
        ui.row({ w: "full", gap: 8, cols: 3 }, [
          metric(t("state.running"), running, "status-success"),
          metric(t("count.waiting"), waiting, "status-warning"),
          metric(t("state.completed"), completed, "status-success"),
        ]),
        d.rows.length === 0 && ui.text(t(total === 0 ? "children.empty" : "children.filtered"), {
          py: 9, size: 12, color: "text-weak",
        }),
        ...d.rows.map(row => childRow(view, d, row, wide, revealMatches)),
      ]),
    ]),
    ui.divider({}),
    ui.col({ key: "footer", gap: 3, px: inset, py: 6, fill: "bg-strong" }, [
      ui.row({ gap: 10, align: "center", wrap: true }, [
        ui.text(t("tree.tokens") + " " + reported(treeTokens, t), { size: 11, color: "text-weak", tabular: true, noWrap: true }),
        ui.text(t("tree.cost") + " " + dollars(treeCost, t), { size: 11, color: "text-weak", tabular: true, noWrap: true }),
      ]),
      ui.row({ gap: 6, align: "center", role: "status" }, [
        ui.icon(d.live ? "status-active" : "clock", { size: 12, color: d.live ? "status-info" : "icon-weak" }),
        ui.text(t(footer), { size: 11, color: "text-weak", grow: 1, shrink: true, minW: 0, truncate: true }),
        d.tree.partial && ui.row({ gap: 4, align: "center" }, [
          ui.icon("warning", { size: 12, color: "status-warning" }),
          ui.text(t("sync.partial"), { size: 11, color: "status-warning", noWrap: true }),
        ]),
      ]),
    ]),
  ])
}
