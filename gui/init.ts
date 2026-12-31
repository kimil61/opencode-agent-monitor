import plugin from "@opencode/plugin"
import ui from "@opencode/ui"

export default plugin.defineWindow(ctx => {
  const layout = ctx.GetService("Layout")
  const sessions = ctx.GetService("Sessions")
  const changed = ctx.CreateSignal()
  sessions.Changed.Connect(() => changed.Fire())
  ctx.AddCommand({
    id: "toggle", title: "Agent Monitor", requiresSession: true,
    run: () => layout.TogglePanel("monitor"),
  })
  ctx.AddPanel({
    id: "monitor", title: "Agent Monitor", pane: "side",
    render: (_view, props) => {
      const session = sessions.Get(props.sessionId)
      return ui.col({ pad: 14, gap: 8 }, [
        ui.text("Agent Monitor"),
        ui.text(session?.title || "No session"),
        ui.text("Events: " + changed.Version()),
      ])
    },
  })
})
