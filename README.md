# DeepSeek Harness Plugins

![DeepSeek Harness Plugins by Carmelo Sammarco](assets/banner.svg)

Five independent plugins for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). Install only the tools you need. Each download is a standalone package.

| Plugin | .tgz ↓ |
| --- | --- |
| **[Codex CLI](#codex-cli)**<br>Start a Codex chat or delegate a task | [1.0.1 ↓](packages/codex-cli-1.0.1.tgz?raw=1) |
| **[Composio Connect](#composio-connect)**<br>Choose which connected accounts Harness can use | [1.1.0 ↓](packages/composio-connect-1.1.0.tgz?raw=1) |
| **[Archive Manager](#archive-manager)**<br>Search archived chats and delete selected conversations | [2.1.0 ↓](packages/archive-manager-2.1.0.tgz?raw=1) |
| **[Workspace Editor](#workspace-editor)**<br>Browse and edit project files beside your chat | [2.1.0 ↓](packages/workspace-editor-2.1.0.tgz?raw=1) |
| **[OpenRouter Cost Tracker](#openrouter-cost-tracker)**<br>Inspect usage, spending and credits | [3.1.0 ↓](packages/openrouter-cost-tracker-3.1.0.tgz?raw=1) |

[Install](#installation) · [Compatibility](#compatibility) · [Development](#development) · [Credits](#license-and-credits)

## Installation

1. Download a **.tgz** above and keep it compressed. If GitHub opens a file page, choose **Download raw file**.
2. Open **Plugins → Add plugin** in Harness. Paste the absolute path to the downloaded file. On macOS, select it in Finder and press **⌥⌘C** to copy the path.
3. Confirm, enable the plugin and restart Harness if prompted. For upgrades, save drafts first. If Harness refuses a duplicate, remove the previous plugin before installing the replacement.
4. Follow the setup steps in the relevant section below. The collection names differ from some labels in Harness. Existing package identifiers are preserved.

<details>
<summary>Terminal installation on macOS and optional integrity check</summary>

Quit Harness and run this example from the download directory. Replace the filename for a different plugin.

```sh
"/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh" \
  plugin --profile desktop add "file:$PWD/composio-connect-1.1.0.tgz" --ignore-scripts
```

Reopen Harness. To verify a single download, compare the result of `shasum -a 256 composio-connect-1.1.0.tgz` with [SHA256SUMS](packages/SHA256SUMS). To verify all five from a checkout, run `(cd packages && shasum -a 256 -c SHA256SUMS)`.

</details>

## Compatibility

The desktop instructions target macOS. Codex CLI declares Harness 0.3.x support starting at 0.3.0-rc.1. Archive Manager also supports the web profile and needs Node.js 18+ for standalone tests. The other plugins rely on host services that may change between releases. Some panels use Italian labels.

Screenshots show the packaged interfaces rendered with simulated host services and example data. Select an image for the full desktop view. Narrow screens use a separate compact layout.

## Codex CLI

Run a full conversation through your local Codex installation or send one task from another chat.

1. Install and sign in to Codex CLI. Open **Plugins → Codex CLI personale**.
2. Select an executable or leave automatic discovery enabled. Choose **Aggiorna modelli** to refresh the catalog.
3. Start a new chat in **Codex** mode and choose a model. In Standard or PTC mode, try `/codex Review @src/index.ts for error handling` instead.

The model list depends on the selected CLI and account. A failed refresh keeps the last valid catalog. Review command and file access requests in chat. This version supports text and file references. Attachments are unsupported. Both Harness and Codex retain conversation state. Reopen the same chat and project to continue.

<a href="assets/screenshots/codex-cli/overview.png">
  <picture>
    <source media="(max-width: 600px)" srcset="assets/screenshots/codex-cli/mobile.png">
    <img src="assets/screenshots/codex-cli/overview.png" width="100%" alt="Codex CLI selection, refresh controls and example model catalog">
  </picture>
</a>

[Plugin files](plugins/codex-cli/) · [Compact preview](assets/screenshots/codex-cli/mobile.png) · [Back to top](#deepseek-harness-plugins)

## Composio Connect

Give Harness access to specific accounts you have already linked in Composio Platform.

1. Open **Settings → Composio**. Enter the project API key and the User ID associated with your connections. Choose **Salva e carica le app**.
2. Select an account and enable each app you want to use. Apps start disabled. For GitHub and Dropbox, **Verifica** runs a read test.
3. Try asking Harness to list your GitHub repositories. The plugin uses Composio sessions directly, so a separate MCP server is optional.

The plugin stores the key in Harness credential storage. Disabling an app leaves the connection active in Composio. Review the [project key permissions](https://docs.composio.dev/reference/authenticating-to-composio/project-api-key-permissions) before granting tool access.

<a href="assets/screenshots/composio-connect/overview.png">
  <picture>
    <source media="(max-width: 600px)" srcset="assets/screenshots/composio-connect/mobile.png">
    <img src="assets/screenshots/composio-connect/overview.png" width="100%" alt="Composio account selection with GitHub and Dropbox enabled">
  </picture>
</a>

[Plugin files](plugins/composio-connect/) · [Compact preview](assets/screenshots/composio-connect/mobile.png) · [Back to top](#deepseek-harness-plugins)

## Archive Manager

Open **Settings → Archive Management**. Search titles, filter by workspace and select individual chats or all visible results. Review the confirmation before deleting. It lists affected conversations and counts linked subagent sessions.

**Delete all archived chats** applies to the whole archive. Deletion is permanent. Independent forks remain available. When Harness cannot check session activity, the panel switches to read-only mode. Finish pending deletions before upgrading from version 1.

<a href="assets/screenshots/archive-manager/overview.png">
  <picture>
    <source media="(max-width: 600px)" srcset="assets/screenshots/archive-manager/mobile.png">
    <img src="assets/screenshots/archive-manager/overview.png" width="100%" alt="Archive search, workspace filter and selected conversation">
  </picture>
</a>

[Plugin files](plugins/archive-manager/) · [Compact preview](assets/screenshots/archive-manager/mobile.png) · [Back to top](#deepseek-harness-plugins)

## Workspace Editor

**Version 2.1.0** adds a draft comparison panel and text size controls. Save any open drafts before upgrading.

Open a chat attached to a local project and select **Editor** in the right sidebar. Choose a file from the tree or search by path. Drag the divider to resize the explorer. In narrow panels, use the back arrow to return to the file list.

| macOS | Action |
| --- | --- |
| ⌘P / ⌘B | Find a file / toggle explorer |
| ⌘S / ⌘⇧S | Save / save all |
| ⌘F / ⌘G | Find and replace / go to line |

Use Ctrl on other systems. In quick search, use ↑ and ↓ to choose a result and press Enter to open it. Use the minus and plus buttons to adjust text size from 11 to 24 pixels. Toggle **A capo automatico** for soft wrapping.

**Protect your edits.** Select **Confronta con il disco** to compare your draft with the saved file. If another program updates the file, a stale save is blocked. Choose **Mantieni bozza** to keep editing. Before reloading, copy the changes you want to keep. **Ricarica dal disco** discards your edits after confirmation. Save All stops at the first failed write. Earlier saves remain on disk.

<details>
<summary>Preview the comparison panel</summary>

<a href="assets/screenshots/workspace-editor/compare.png">
  <picture>
    <source media="(max-width: 600px)" srcset="assets/screenshots/workspace-editor/compare-mobile.png">
    <img src="assets/screenshots/workspace-editor/compare.png" width="100%" alt="Unsaved draft and saved JavaScript file in the comparison panel">
  </picture>
</a>

</details>

The editor supports UTF-8 text up to 512 KiB. Larger files and binary documents use native previews when available. Save before closing Harness. Drafts live in memory and a changed file on disk triggers a conflict warning.

**Eliminati di recente** can restore eligible files for up to 30 minutes within the same session and project. The in-memory limit is 10 files or 32 MiB. Restarting the service clears this history. Keep a backup.

<a href="assets/screenshots/workspace-editor/overview.png">
  <picture>
    <source media="(max-width: 600px)" srcset="assets/screenshots/workspace-editor/mobile.png">
    <img src="assets/screenshots/workspace-editor/overview.png" width="100%" alt="Workspace Editor with a JavaScript travel planner open in CodeMirror">
  </picture>
</a>

[Plugin files](plugins/workspace-editor/) · [Compact preview](assets/screenshots/workspace-editor/mobile.png) · [Back to top](#deepseek-harness-plugins)

## OpenRouter Cost Tracker

Use a direct OpenRouter route at `https://openrouter.ai/api/v1`. Open **Settings → OpenRouter cost** after a request. Pick a period, check projects to filter totals and click a project name for model and request details. **Esporta CSV** exports the selected period. The chart displays up to 90 days.

- **Usage** separates confirmed charges, estimates and missing prices. Check diagnostics if you use a proxy or see partial coverage.
- **Balance** is optional. To display organization credits, configure a read-only organization [Management API key](https://openrouter.ai/settings/management-keys) under **Connessione OpenRouter e avvisi**. The account balance includes other applications. The report covers observed Harness requests.
- **History** stores usage metadata, project paths and amounts locally. The tracker excludes prompts, replies and API keys from the usage log. **Elimina storico** removes a project's records across all dates, including those outside the filter.

<a href="assets/screenshots/openrouter-cost-tracker/overview.png">
  <picture>
    <source media="(max-width: 600px)" srcset="assets/screenshots/openrouter-cost-tracker/mobile.png">
    <img src="assets/screenshots/openrouter-cost-tracker/overview.png" width="100%" alt="OpenRouter balance, daily spending and per-project token totals">
  </picture>
</a>

[Plugin files](plugins/openrouter-cost-tracker/) · [Compact preview](assets/screenshots/openrouter-cost-tracker/mobile.png) · [Back to top](#deepseek-harness-plugins)

## Development

Each folder is an independent package. The archives in [packages](packages/) mirror the corresponding directories in [plugins](plugins/). The collection adds MIT licensing metadata where needed and centralizes the original installation notes here. Public filenames have changed. All five internal identifiers are preserved. Workspace Editor 2.1.0 includes a new frontend built for this collection.

| Directory | Package identifier | Development files |
| --- | --- | --- |
| [codex-cli](plugins/codex-cli/) | `@carmelosammarco/dsh-subagent-codex-cli` | TypeScript, client JS, build script, compiled output and tests |
| [composio-connect](plugins/composio-connect/) | `@local/composio-platform` | JavaScript in `lib/` and locales |
| [archive-manager](plugins/archive-manager/) | `dsh-archive-management-local` | JavaScript in `lib/` and tests |
| [workspace-editor](plugins/workspace-editor/) | `@local/workspace-editor` | Host JS, JSX, CSS, lockfile, build and release scripts, tests |
| [openrouter-cost-tracker](plugins/openrouter-cost-tracker/) | `@local/openrouter-cost-tracker` | JavaScript modules, locales and tests |

### Build Workspace Editor

The frontend was rewritten for 2.1.0. The distribution includes the [JSX interface](plugins/workspace-editor/src/main.jsx), [styles](plugins/workspace-editor/src/ui.css), [CodeMirror setup](plugins/workspace-editor/src/code.js), [document model](plugins/workspace-editor/src/model.js) and [host module](plugins/workspace-editor/index.js). Harness provides React at runtime. No development install is required to use the plugin.

Run these commands from the repository root with Node.js 22+, npm and tar. The release script rebuilds the frontend and third-party notices, runs tests and packages the sources, lockfile and runtime together.

```sh
cd plugins/workspace-editor
npm ci --ignore-scripts
npm run build
npm test
npm run release -- ../../packages
cd ../..
```

When building from an extracted .tgz, run the same npm commands inside the extracted package and omit the destination argument to write the archive to `dist/`. For a new release, update the version with npm, replace the previous download, update this catalog and regenerate checksums.

### Test the collection

Run the included unit tests from the repository root with a recent Node.js release.

```sh
npm --prefix plugins/codex-cli test
npm --prefix plugins/archive-manager test
npm --prefix plugins/workspace-editor test
npm --prefix plugins/openrouter-cost-tracker test
```

To rebuild Codex CLI, use Node.js 22+ and install the development dependencies in its directory with `npm install --ignore-scripts`, then run `npm run build`. The integration tests require the macOS Harness runtime. For the simulated CLI test, run `chmod +x tests/fake-codex.mjs` if needed and `DSH_HOME="$(mktemp -d)" npm run test:chat-controls` from that directory.

To add a plugin, create `plugins/<slug>/`, include its manifest, runtime, patch and notices, and run `npm pack --ignore-scripts --pack-destination ../../packages` inside that directory. Rename the archive to `<slug>-<version>.tgz`, update the catalog, add wide and narrow previews, and regenerate checksums with `(cd packages && shasum -a 256 *.tgz > SHA256SUMS)`. Keep credentials, local profiles and usage logs out of the repository.

## License and credits

Maintained by **Carmelo Sammarco**. Independent community collection. [MIT license](LICENSE) for original contributions. Third-party notices and licenses remain in effect.

- Codex CLI derives from DeepSeek's `@deepseek-ai/dsh-subagent-codex` 0.2.2-rc.5. See [upstream notes](plugins/codex-cli/UPSTREAM.md) and [DeepSeek's MIT license](plugins/codex-cli/LICENSE).
- Archive Manager retains its [MIT notice](plugins/archive-manager/LICENSE). The original documentation credits [dsh-archived-chats](https://github.com/Ultroncn/dsh-archived-chats) as a functional reference.
- Workspace Editor includes CodeMirror and Lucide. See [third-party notices](plugins/workspace-editor/THIRD-PARTY.txt).
