# Contributing

Agent Monitor is a Rune window plugin. The manifest and TypeScript sources live in `gui/`. The experimental `1.22` GUI contract is the target, and the package pins the `2.7.0` SDK for type checking. See the [compatibility notes](docs/compatibility.md).

## Local checks

From the source directory, run the checks with Bun.

```sh
bun install --frozen-lockfile
bun run check
bun test
```

To exercise the native GUI with synthetic data, run the optional integration test using Node.js 22 or later and the Desktop executable. Run this only on a trusted checkout. The test launches a development copy with a scratch profile and a loopback fixture. It writes screenshots and UI trees under the ignored `.local/` directory.

```sh
node tests/desktop-smoke.mjs opencode-desktop
```

If the executable is outside PATH, supply its full path as the last argument.

Use the [project-local install](README.md#install-for-one-project) to test approval and discovery on Desktop. For a trusted development checkout, use the [one-launch plugin flag](README.md#optional-development-launch). When reporting a change, include the Desktop version, operating system, steps to reproduce, and checks you actually ran. Use synthetic sessions or remove private data from logs and screenshots. Note when a result comes from a headless fixture.

Keep the panel read-only and preserve its native Rune UI and English and Korean catalogs. Keep runtime reads scoped to the current session tree and the active Desktop server. See the [GUI plugin guide](https://opencode.ai/docs/build/plugins/gui/) and the [verification record](docs/verification.md).
