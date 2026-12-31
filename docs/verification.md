# Verification record for 0.1.0-alpha.1

The installed Windows executable identified itself as `opencode-rune 2.7.0 (stable)`. The bundled CLI and pinned plugin declarations were 2.7.0. Other operating systems and releases remain untested.

| Check | Evidence | Scope |
| --- | --- | --- |
| Native load | The plugin index listed the 1.22 window plugin, side panel and toggle command. The built-in busy-subagents scene showed the routed title, two busy children and an idle child with unknown outcome. | Installed Desktop, headless development launch |
| Discovery | A separate scratch config directory produced the Installed approval dialog reporting UI and read-only access. The development plugin switch showed Off and then On in the plugin inspector. | No approval or registration in a personal profile |
| Rendering and events | Thirteen renderer scenarios cover compact dark and wide light layouts, empty and 50-child trees, collapse, navigation to a child and back, deep refresh, settings, recent results, hiding completed rows, approval and input waits, and a streamed failure with HTTP 429. | Real Desktop renderer with a synthetic loopback server |
| Existing data | A read-only CLI probe resolved a child to its root. All five sessions in that family had token totals, execution times and known outcomes. | Metadata only, separate from the GUI checks |
| Logic | Bun tests cover 0, 1, 10, 25, 50 and 1,000-level samples, data validation, outcomes, pagination, filters, duplicate events, disconnect/reconnect, stale requests and disposal. | Synthetic sessions and a controlled scheduler |

[Compact dark capture](../assets/screenshots/desktop.png) · [Wide light capture](../assets/screenshots/light.png). Both images use invented session and provider data. The example provider is intentionally unavailable for inference.

## Limits

- A separate live check used one real general subagent. Desktop development captures showed running and completed states with matching token counts. Production-profile approval and prolonged use remain unverified. Do not treat this as a release candidate.
- The panel starts with Desktop's known family and loads the root, ancestor chain and children of known parents. **Refresh** also checks previously unseen branches. Discovery stops at 32 ancestors or 64 child-list pages. Totals describe loaded sessions. A partial result, missing counters or missing positive cost produces N/A for the affected aggregate.
- The API supplies the latest busy and idle times and last outcome. Waiting may be reflected in an ancestor's host status. Cancelled includes interruptions. Failure details are limited to a known HTTP error code. No provider error bodies are retained.
- The model grouping uses each session's selected model and cumulative usage. It cannot attribute past turns to different models. Reading message bodies to reconstruct billing history is outside the panel's scope. Cost is the host's reported USD estimate and may differ from an invoice.
- The panel uses one active family per window. Unrelated sessions are discarded after discovery. Execution changes are coalesced for 350 ms before reconciliation. UI updates batch for 90 ms and the active duration clock runs at most once per second. No recurring network poll is scheduled.

## Reproduce

Run the [development checks](../CONTRIBUTING.md) on a trusted checkout. The renderer harness stages the unmodified GUI beside a small driver that opens the side panel through Layout. It uses separate scratch profiles, no personal service endpoint, and a synthetic HTTP server bound to an ephemeral loopback port. The command bypasses normal approval for the staged development plugins. The ignored `.local/` directory contains diagnostic trees and images. Do not publish raw trees or logs.

For production validation, enable the reviewed plugin through the normal consent dialog, observe a naturally occurring subagent run, compare statuses and usage with the host, switch sessions, then disable and remove the plugin. Check that unrelated sessions, settings and plugins are unaffected.
