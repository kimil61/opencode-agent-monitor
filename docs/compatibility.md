# Desktop compatibility investigation

Target: stable OpenCode Rune 2.7.0 on Windows. The [GUI guide](https://opencode.ai/docs/build/plugins/gui/) targets 1.22. The [2.7.0 declarations](https://github.com/anomalyco/opencode/blob/v2.7.0/packages/desktop/plugins/opencode.d.ts) say 1.23. Target the common 1.22 surface, type-check against the exact 2.7.0 SDK, and verify in the installed renderer.

| Area | Source and constraint |
| --- | --- |
| Side tab, command, navigation | Window half, AddPanel, Layout, Tabs. No Electron or CSS. |
| Tree, routing, waits | Sessions.Get/List/Changed/RoutedChanged. Cache may be incomplete. Scope by server and parent, guard cycles. |
| Completion and usage | [Session API](https://opencode.ai/docs/build/api#session) via host GET. Idle alone cannot prove success. Desktop usage is last step and cost can include descendants. |
| Live updates | Debounced host signals. Visible duration clock only. Ignore obsolete responses. |
| Theme, localization, preferences | Native semantic tokens, I18n, named plugin store. |
| Boundaries | No server plugin, RPC, credentials, prompt fetch, external HTTP, disk or process capabilities. |

[Workbench](https://github.com/henrikogaard/opencode-plugins) at 7e22595 targets plugin 2.2 and Electron. No explicit reuse license found in the checkout. [Subagents GUI](https://github.com/nguyenhoanhson797/opencode-subagents-gui/releases/tag/v0.2.0) is an MIT native alternative with management features and tracking of cached sessions. This monitor is independently written for read-only use and root-preserving navigation. Neither project's code is included.
