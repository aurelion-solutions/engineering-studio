# Aurelion Engineering Studio

A [Visual Studio Code](https://code.visualstudio.com/) extension that integrates **Aurelion Engineering Studio** tooling and workflows into the editor.

## Features

- **Applications tree** (Aurelion activity bar): applications from `GET /api/v0/applications`; a click opens the application panel, which lists the connectors matching its tags. **Add application…** in the view title creates one, **Delete application…** in its context menu deletes it.
- **Connectors tree**: every registered connector (`GET /api/v0/connector-instances`) with its kind, tags and online state. **Edit tags…** replaces its tags, **Remove connector…** deletes its registration.
- **Workflows tree**: runs by status, **All workflows** and **Workers**. A workflow opens as a graph of its steps; a run shows every step's status, arguments, result and error, and is cancelled, run again, approved or refused from its panel. A workflow is started from the view title.
- **Workflow files**: `**/workflows/*.yaml`, GitHub's own left out, get completion and checks from the backplane's schema (needs the [YAML extension](https://marketplace.visualstudio.com/items?itemName=redhat.vscode-yaml)).
- **Log streaming**: `Aurelion: Show logs for application…` and `Aurelion: Toggle log streaming for application` commands open a native `OutputChannel` per app — searchable with `Cmd+F`, copy-pasteable, no webview overhead.
- **Backplane switcher**: the status bar shows the backplane in use (`$(server-environment) lima`); a click, or `Aurelion: Switch backplane`, lists the backplanes in the settings and makes the chosen one current.
- **Status bar**: shows `$(plug) N apps`; switches to `$(warning) Aurelion backplane unreachable` on failed refresh; click reveals the Applications view.
- **Command Palette integration**: all actions (`Refresh applications`, `Show logs`, `Toggle log streaming`, `Focus application…`, `Reveal applications view`) are discoverable via `Cmd+Shift+P` → `Aurelion:`.
- **Empty-state guidance**: when the Applications tree is empty, a welcome message with a **Refresh** link is shown inline, along with a hint to check `aurelion.engineeringStudio.backplane` in Settings.

Not in scope yet: application edit modal, password-policy placeholders, and the JSON **Application configuration** editor block.

## Settings

| ID | Default | Purpose |
|----|---------|---------|
| `aurelion.engineeringStudio.backplane` | `local` → `http://localhost:8000` | The backplanes Studio knows and the one in use (below). A switch refreshes every view. |
| `aurelion.engineeringStudio.logStreamPollMs` | `2500` | Polling interval in milliseconds for the log stream. Minimum 500ms. |
| `aurelion.engineeringStudio.refreshIntervalMs` | `0` | Auto-refresh interval for the Applications tree. `0` disables auto-refresh (manual only). Minimum effective value is 5000ms. |

### Backplanes

Each backplane has a name and the `url` of its API; `current_backplane` names the one in use:

```json
"aurelion.engineeringStudio.backplane": {
  "current_backplane": "lima",
  "backplanes": {
    "local": { "url": "http://localhost:8000" },
    "lima": { "url": "https://backplane.aurelion.test" }
  }
}
```

`issuer` is where a person signs in to that backplane (Glyph). Studio then calls the backplane with that person's token: the first call it refuses (401) asks to sign in, and **Aurelion: Sign in to backplane** does it at any time. The browser opens Glyph's sign-in page and comes back to VS Code; the session shows under Accounts and is kept in VS Code's secret storage, one per backplane, until its token expires or the backplane's `issuer` changes in the settings. A backplane without `issuer` is called without a token.

```json
"lima": { "url": "https://backplane.aurelion.test", "issuer": "https://glyph.aurelion.test" }
```

Every backplane is checked, not only the one in use. A `current_backplane` that names none of them, or a `url` that is not an http or https address, turns the status bar item red, and its tooltip says which field is wrong.

## Requirements

- [VS Code](https://code.visualstudio.com/) **1.90** or newer (see `engines.vscode` in `package.json`).
- [Node.js](https://nodejs.org/) **18** or newer (current LTS recommended; `fetch` in the extension host).
- [pnpm](https://pnpm.io/) **10** (version is pinned in `package.json` → `packageManager`). Enable [Corepack](https://nodejs.org/api/corepack.html) with `corepack enable`; pnpm will be used automatically when you run `pnpm install` in this folder.
- A running [backplane](https://github.com/aurelion-solutions/backplane) at the address in the settings.

## Usage

1. Open the **Aurelion** icon in the **Activity Bar**.
2. Open the **Applications** view. If no applications are shown, click the **Refresh applications** link in the empty-state message, or run `Aurelion: Refresh applications` from the Command Palette (`Cmd+Shift+P`).
3. Expand an application node to see its **connector instances** with online/offline state.
4. Right-click an application node for context menu actions: **Focus Application**, **Open Logs**, **Toggle Log Streaming**, **Refresh Application**.
5. Right-click a connector instance node to **Copy Connector Instance Id**.
6. Use `Aurelion: Show logs for application…` (`Cmd+Shift+P`) to open a log `OutputChannel` for any loaded app. Use `Aurelion: Toggle log streaming for application` to enable/disable live streaming.

## Development

### Install dependencies

```bash
cd aurelion-engineering-studio
pnpm install
```

### Build

```bash
pnpm run compile
```

Output goes to `out/`; the entry point is set by the `main` field in `package.json`.

### Watch mode

```bash
pnpm run watch
```

Useful together with debugging (below).

### Linting

```bash
pnpm run lint        # verify
pnpm run lint:fix    # format + safe autofix + import order
```

Uses [Biome](https://biomejs.dev/) 2 (`biome.jsonc`) for formatting, linting and
import sorting. `console` is an error here — log through the extension's own
output channel instead.

### Run the extension (debug)

```bash
code --extensionDevelopmentPath="$PWD"
```

A new **[Extension Development Host]** window opens with the extension loaded. Use the **Aurelion** activity bar entry and the **Applications** view.

### Package a `.vsix`

After installing dependencies and building:

```bash
pnpm exec vsce package
```

or

```bash
pnpm run package
```

This produces `aurelion-engineering-studio-<version>.vsix` (version from `package.json`). Install via **Extensions → … → Install from VSIX…**.

Publishing to the Marketplace requires a publisher account and the `publisher` field in `package.json`; see the [publishing documentation](https://code.visualstudio.com/api/working-with-extensions/publishing-extension). The manifest includes a **128×128** PNG `icon`, `galleryBanner` (store page header), and `license` as recommended for the gallery.

## Project layout

| Path | Purpose |
|------|---------|
| `src/extension.ts` | Activation, tree view + status bar + log streamer wiring, settings listener |
| `src/api/` | HTTP client and DTOs for Platform API entities |
| `src/integrations/applications/` | `ApplicationsTreeDataProvider`, its mapper and display strings |
| `src/integrations/connectors/` | `ConnectorsTreeDataProvider` and the pure helpers for its rows and tag input |
| `src/integrations/workflows/` | `WorkflowsTreeDataProvider`, run statuses, the start form's model and the YAML schema |
| `src/panels/` | Detail and start panels, with a renderer per kind of object |
| `src/integrations/logs/` | `LogChannelRegistry` + `LogStreamer` for per-app `OutputChannel` log streaming |
| `src/integrations/statusBar/` | `StatusBarController` + `computeConnectorSummary` helper |
| `src/integrations/commands/` | Type-guards (`guards.ts`) for context-menu command arguments |
| `out/` | Compiled JavaScript (not committed) |
| `package.json` | Extension manifest: `contributes`, dependencies |
| `media/icon.png` | Activity bar / marketplace icon |
| `LICENSE` | Apache License 2.0 text (packaged as `LICENSE.txt` in the `.vsix`) |
| `pnpm-lock.yaml` | Locked dependency versions (commit to the repository) |
| `tsconfig.json` | Strict TypeScript, `outDir`: `out` |
| `biome.jsonc` | Formatter and lint rules |
| `.vscodeignore` | Files excluded when packaging with `vsce` |

## Conventions

- **Contribution IDs** use the `aurelion.engineeringStudio.*` prefix.
- **HTTP** runs in the extension host (`src/api/platformClient.ts`) — no browser CORS limitations; calls go directly from Node.
- **Sources** are TypeScript; the published package contains `out/` only — `src/` is listed in `.vscodeignore`.

## License

Apache License 2.0 — see `LICENSE` and the `license` field in `package.json`.
