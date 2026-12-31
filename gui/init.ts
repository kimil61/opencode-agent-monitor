import plugin from "@opencode/plugin"
import ui from "@opencode/ui"
import { monitor } from "./services/monitor.ts"
import { visibleRows } from "./services/tree.ts"
import { renderPanel } from "./components/panel.ts"
import type { Preferences } from "./types.ts"

export default plugin.defineWindow(ctx => {
  const layout = ctx.GetService("Layout")
  const tabs = ctx.GetService("Tabs")
  const clock = ctx.GetService("System")
  const i18n = ctx.GetService("I18n")
  const hidden = ctx.GetService("Store").Value("hide-done", false)
  const t = (key: string) => i18n.T(key)
  const changed = ctx.CreateSignal()
  const redraw = () => changed.Fire()
  const feed = monitor(ctx, task, redraw)
  const collapsed = new Set<string>()
  const searchEditor = ctx.CreateEditor("")
  let family = ""
  let prefs: Preferences = { hideDone: hidden.Get(), filter: "all", query: "", settings: false, stats: false }

  function change(patch: Partial<Preferences>) {
    prefs = { ...prefs, ...patch }
    if (patch.hideDone !== undefined) hidden.Set(patch.hideDone)
    redraw()
  }
  searchEditor.Changed.Connect(query => change({ query }))
  hidden.Changed.Connect(hideDone => { prefs.hideDone = hideDone; redraw() })

  ctx.AddCommand({
    id: "toggle", title: t("toggleCommand"), requiresSession: true,
    run: () => layout.TogglePanel("monitor"),
  })
  ctx.AddPanel({
    id: "monitor", title: "Agent Monitor", pane: "side", icon: "branch", width: 385,
    onClose: props => { if (feed.current().selected === props.sessionId) feed.stop() },
    render: (view, props) => {
      if (!props.active) {
        if (feed.current().selected === props.sessionId) feed.stop()
        return null
      }
      try {
        feed.select(props.sessionId)
        const { tree, syncing, live, owner, selected } = feed.current()
        if (!tree) return ui.text(t("emptySession"), { pad: 14, color: "text-weak" })
        const key = owner + "/" + tree.root.id
        if (family !== key) { collapsed.clear(); family = key }
        const version = [key, selected, changed.Version(), syncing, live, props.width, props.height,
          view.dark, i18n.Locale().id, searchEditor.Version()].join("|")
        return view.Memo("monitor", version, () => renderPanel(view, props, {
          tree, rows: visibleRows(tree, collapsed, prefs), selected, collapsed, now: clock.Now(),
          live, syncing, prefs, t, searchEditor, change, date: ms => i18n.Date(ms, "monthDayTime"),
          refresh: () => { feed.refresh(true); redraw() },
          toggle: id => {
            if (collapsed.has(id)) collapsed.delete(id)
            else collapsed.add(id)
            redraw()
          },
          open: id => {
            tabs.Open({ server: owner, sessionId: id })
            layout.OpenPanel("monitor", { sessionId: id })
          },
        }))
      } catch {
        return ui.text(t("unavailable"), { pad: 14, color: "status-danger" })
      }
    },
  })
})
