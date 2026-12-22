English · [简体中文](README_zh.md)

# NovaPath

NovaPath is an open-source AI desktop assistant. Use natural language to work with files in your workspace, edit Office documents, browse the web, or schedule recurring tasks.

## Everything in the box

| Capability | What you get |
| --- | --- |
| **Cowork sessions** | Long-running tasks on local projects with streaming progress, tool timelines, inline approval dock, session forks, automatic context compaction, and configurable permission presets (`read-only`, `workspace-write`, full access). |
| **Native mobile apps (iOS, Android, HarmonyOS)** | SwiftUI, Jetpack Compose, and ArkUI companion clients over HTTPS/WebSocket for multi-device switching, live session streaming, remote approvals, hold-to-talk voice input, verified artifact downloads, and image sharing. |
| **Office & creative workflows** | Native in-app editing for `.docx`, `.xlsx`, and `.pptx` via live agent bridges, plus guided PPT creation, image generation and in-place editing, and Remotion video workflows. |
| **Artifacts & sharing** | Live side-panel previews for HTML, SVG, Mermaid, images, video, Markdown, code, PDF, Office files, and local web services, with one-click link sharing. |
| **Built-in browser & search** | An in-app browser the agent can drive, with tabs, saved logins, passkey (WebAuthn) support, visual annotations, and built-in web search. |
| **Computer use** | Desktop GUI automation so the agent can operate native apps on Windows x64 and macOS 13 or later. |
| **Multi-agent & delegation** | Create agents with independent personas, models, skills, and working directories; add ready-made experts from the Expert Plaza; spawn subagents or delegate across agents with visible subagent sessions in the sidebar; bind agents to IM channels. |
| **Skills & Kits** | Role-based kits plus built-in skills for Word, Excel, PowerPoint, PDF, web search, Remotion video, frontend design, stock research, content writing, IMAP/SMTP email, and more. See [`SKILLs/`](SKILLs). |
| **DSH plugins & ecosystem** | Install, toggle, or remove DeepSeek Harness plugins from **Settings → Plugins** (using bundled `pnpm`), open the DSH Ecosystem View, use official bundles (AgentTeam, Worktree, LiveShare, DeepSeek Chat Import), and access the built-in `dsh` CLI shim. |
| **MCP connectors** | Add local (`stdio`) or remote (`Streamable HTTP` / `SSE`) MCP servers from the marketplace, sign in with OAuth, and filter which tools each server exposes. |
| **IM channels & slash commands** | WeChat, WeCom, DingTalk, Feishu/Lark, QQ, Telegram, and Discord via NovaPath's bundled DSH channels driver, with unified slash commands (`/stop`, `/new`, `/model`, `/permission`, `/compact`, `/status`, `/help`) and per-bot agent routing. |
| **Scheduled tasks** | Built-in SQLite scheduler (`LobsterScheduler`) with templates, run logs, per-task working directories, and automatic IM result delivery. |
| **Desktop companion & voice** | A floating orb for quick prompts, screenshots, and actions on selected text (translate, read aloud, and more), plus built-in voice input (ASR). |
| **Memory** | Local Markdown workspace files (`AGENTS.md`, `MEMORY.md`, `SOUL.md`, `USER.md`, daily notes) carry preferences across sessions. Legacy Dreaming diaries remain readable in memory settings. |
| **Models** | Built-in models (DeepSeek, Kimi, Qwen, GLM, MiniMax, and more) after sign-in, or bring your own API keys for OpenAI, Anthropic, Gemini, xAI, OpenRouter, Doubao, Qianfan, StepFun, MiMo, Ollama, LM Studio, and any OpenAI-compatible endpoint. |
| **Library** | Unified workspace view of every local artifact and shared file your agents generate across sessions. |

## Things to try

| Scenario | Example prompt |
| --- | --- |
| Build a local tool | "I still track inventory and sales in Excel. Build a local inventory system that records purchases and sales, calculates stock and profit, and opens in my browser." |
| Analyze local data | "Use `product-growth.xlsx` to build a visual dashboard and summarize the main growth drivers." |
| Make a deck | "Research the AI agent market and turn the findings into a presentation." |
| Check a web dashboard | "Open the ads dashboard every morning, check spend and conversion anomalies, and summarize likely causes." |
| Screen documents | "Turn the resumes in this folder into a screening sheet and shortlist the strongest candidates against the JD." |
| Run scheduled work | "Every weekday at 9 AM, collect yesterday's AI news and send me a concise digest." |
| Dispatch from mobile | *(From iOS / Android on the go)* "Summarize this week's project notes in my workspace folder into a Word weekly report, and ask me before sending the summary." |

## How it works

```mermaid
flowchart LR
  subgraph Mobile["Mobile companion apps (iOS · Android · HarmonyOS)"]
    iOS["iOS App<br/>SwiftUI · SQLite · Quick Look"]
    Android["Android App<br/>Jetpack Compose · Material 3"]
    HarmonyOS["HarmonyOS<br/>ArkTS · ArkUI"]
  end

  subgraph Desktop["NovaPath Desktop (macOS · Windows · Electron)"]
    UI["Renderer<br/>React · Redux · Tailwind<br/>sessions · artifacts · Office editors"]
    Main["Main process<br/>Cowork · SQLite · LobsterScheduler<br/>Remote sync · MCP/OAuth · Browser"]
    subgraph DshHost["Bundled DeepSeek Harness"]
      DSH["DSH Agent runtime"]
      HostBundle["@novapath/dsh-bundle<br/>host tools · guards · bridges"]
      Channels["@novapath/dsh-channels<br/>IM channel drivers"]
    end
    UI <-->|"preload IPC"| Main
    Main <-->|"session control · config · events"| DSH
    DSH <--> HostBundle
    Main <-->|"inbound · replies"| Channels
  end

  Mobile <-->|"HTTPS · WebSocket<br/>sync · approvals · artifacts"| Main
  DSH --> Models["LLM providers<br/>Built-in · BYOK · Local"]
  HostBundle --> Tools["Local tools<br/>Files · shell · MCP · browser<br/>Office · computer use · DSH plugins"]
  Chat["IM chat apps<br/>WeChat · WeCom · Feishu · DingTalk …"] <--> Channels
```

- **Cowork (Desktop product layer):** Owns sessions, messages, permission presets, artifacts, Office editor bridges, SQLite scheduling (`LobsterScheduler`), MCP OAuth, remote sync, and IM bindings.
- **[DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness):** Runs the agent as an offline-complete bundled runtime (`@deepseek-ai/dsh`, pinned in [`package.json`](package.json)). NovaPath layers two first-party Cordis bundles under [`dsh-bundles/`](dsh-bundles):
  - `novapath-host` (`@novapath/dsh-bundle`): model/web-search/MCP bridges, persona and workspace scoping, progressive tool disclosure, approval guards, multi-agent delegation, ops RPC, and privacy/telemetry disabling.
  - `novapath-channels` (`@novapath/dsh-channels`): native drivers and unified slash commands for WeChat, WeCom, DingTalk, Feishu/Lark, QQ, Telegram, and Discord.
- **Mobile Remote-Control Protocol:** `apps/ios`, `apps/android`, and `apps/harmony` negotiate capability-gated data projections over HTTPS and WebSocket (see [`apps/ios/docs/remote-control.md`](apps/ios/docs/remote-control.md)), streaming real-time runs, per-session subscriptions, remote approvals, and SHA-256 verified artifact downloads while keeping execution on your desktop.
- **Process isolation:** The Electron renderer is sandboxed with context isolation and communicates with the main process exclusively through the preload IPC bridge.

### Repository structure

```text
novapath/
├── src/                # Desktop app (Electron main process, preload, React/Redux renderer, shared types)
├── apps/
│   ├── ios/            # Native iOS companion app (Swift / SwiftUI / SQLite)
│   ├── android/        # Native Android companion app (Kotlin / Jetpack Compose / Material 3)
│   └── harmony/        # Native HarmonyOS companion app (ArkTS / ArkUI / C++)
├── dsh-bundles/        # First-party Cordis bundles (@novapath/dsh-bundle & @novapath/dsh-channels)
├── SKILLs/             # Bundled NovaPath skills (Office, PDF, Remotion, email, research, etc.)
├── scripts/            # Pinned DSH runtime builder, version-scoped patches, and installer packaging
├── specs/              # Feature, refactor, and bugfix design specs
└── tests/              # Packaging, runtime, and integration tests
```

## Build from source

### Desktop (macOS & Windows)

**Prerequisites:** Node.js `>=24.22.3 <25`, npm `>=11.17.0 <12`, Git, and `tar`. (`.npmrc` sets `engine-strict=true`, so other Node.js or npm versions fail at install; upgrade older npm with `npm install -g npm@11.17.0`.)

```bash
npm ci

# Check the pinned DSH runtime, rebuild if needed, then start Electron
npm run electron:dev
```

- No global `pnpm` install is needed (the DSH runtime build bundles the pinned `pnpm` from `package.json`). `better-sqlite3` ships prebuilt N-API binaries, so Windows does not require Visual Studio C++ Build Tools for `npm install` or `electron:dev`.
- When updating an existing checkout after a DSH upgrade, ensure Node.js is `>=24.22.3 <25` and re-run `npm install` (or `npm ci`) so `electron` matches the pinned version in `package.json` (which provides the embedded Node.js runtime DSH runs on); `npm run electron:dev` then rebuilds `vendor/dsh-runtime/current` automatically.
- Set `DSH_NPM_REGISTRY=<url>` to override the npm registry when fetching `@deepseek-ai/dsh`, or `DSH_FORCE_BUILD=1` to force a runtime rebuild.
- Verify the runtime and privacy guard after runtime or patch changes: `npm run dsh:runtime:verify` · `npm run dsh:upgrade-check` · `npm run dsh:e2e`.

### iOS (`apps/ios`)

**Prerequisites:** Xcode with **iOS 27.1 SDK or later** (verified with Xcode 27.2; deployment target **iOS 15.0+**), Ruby, and Bundler (`1.17.2` / CocoaPods `1.12.1`).

```bash
cd apps/ios
bundle install --path vendor/bundle
LOBSTER_BUILD=public bundle exec pod install --deployment
open Novapath.xcworkspace
```

Select the `Novapath` scheme and an iOS Simulator in Xcode, then click **Run**. See [`apps/ios/README.md`](apps/ios/README.md) for physical-device signing (`Config/Local.xcconfig`), `NovapathTests`, Duo foldable layout checks, and staged open-source audits.

### Android (`apps/android`)

**Prerequisites:** Android Studio, JDK 17 or 21, Android SDK Platform 36, and an emulator or device running **Android 7.0 (API 24)+**.

```bash
cd apps/android
./gradlew -Plobster.build=public :app:assembleDebug :app:testDebugUnitTest
```

The debug APK is written to `app/build/outputs/apk/debug/app-debug.apk`. You can also open `apps/android` directly in Android Studio and run the `app` configuration. See [`apps/android/README.md`](apps/android/README.md) for configuring `LOBSTER_TEST_API_ORIGIN`, device tests, and open-source audit scripts.

### HarmonyOS (`apps/harmony`)

Open [`apps/harmony`](apps/harmony) in DevEco Studio, sync the project and build the `entry` module. See the [HarmonyOS guide](apps/harmony/README.md) for setup and tests.

### Package desktop installers

Build on a host matching the target OS and architecture so native dependencies match. Outputs go to `release/`. On Windows, `dist:win` also compiles the patched `selection-hook` addon (`build:selection-hook`), which requires Visual Studio C++ Build Tools ("Desktop development with C++").

```bash
npm ci
npx rimraf dist dist-electron

# Local testing without a Developer ID or notarization
NOVAPATH_ADHOC_SIGN=1 CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac:arm64

npm run dist:mac:arm64   # macOS Apple Silicon (.dmg)
npm run dist:mac:x64     # macOS Intel (.dmg)
npm run dist:win         # Windows x64 full offline NSIS installer (.exe)
```

<details>
<summary>Windows channel builds, CDN web installers &amp; packaging pipeline details</summary>

Windows distribution variants (channel builds and CDN web installers):

```bash
# Full offline installer tagged for a distribution channel
npm run dist:win:channel -- --keyfrom <channel> [--silent]

# Lightweight web installer stub that downloads the .nsis.7z app payload from your CDN
npm run dist:win:web -- --keyfrom <channel> [--silent] [--pkg-base-url <cdn-dir> | --pkg-url <package-url>]
```

How the packaging pipeline works:

- **Self-contained DSH runtime:** `scripts/build-dsh-runtime.cjs` fetches the pinned `@deepseek-ai/dsh` npm package (no sibling source checkout required), installs platform/arch production dependencies plus a pinned `pnpm` (`package-manager/pnpm`) for end-user plugin installs, applies version-scoped patches from `scripts/dsh-patches/<dsh.version>/`, prunes redundant heavy native packages (`libreoffice-kit-*`, `sherpa-onnx-*`) that NovaPath replaces natively, and caches the result under `vendor/dsh-runtime/<target>` (reused automatically when target, versions, and patch hashes match).
- **macOS (`.dmg`):** Ships `dsh-runtime/`, `dsh-bundles/`, `SKILLs/`, and optional `computer-use/` under `Contents/Resources/`. `afterPack` strips `node_modules/.bin` symlinks inside packaged DSH trees for codesign compatibility, and `dist:mac:arm64` runs `dsh:upgrade-check` before packaging.
- **Windows (NSIS `.exe` & `nsis-web`):** Runs `predist:win` (`dsh:runtime:win-x64`), enforces the `verify:installer-patches` gate (`patches/app-builder-lib+*.patch`), builds `selection-hook`, prepares the embedded Windows Python 3.11 runtime (`setup:python-runtime`), and packs `dsh-runtime/`, `dsh-bundles/`, `SKILLs/`, and `python-win/` into a single `win-resources.tar` unpacked by `unpack-dsh-resources.cjs` during installation for faster installs. Run `npm run setup:mingit` if you also want bundled PortableGit for Git-sourced DSH plugin installs without system Git.
- **Standalone runtime archives:** Maintain CDN-hosted runtime tarballs in `package.json` (`dsh.runtimes`) with `npm run dsh:runtime:pack`, `npm run dsh:runtime:url`, and `npm run dsh:runtime:verify-urls`.

</details>

See [CONTRIBUTING.md](CONTRIBUTING.md) for offline/private-mirror environment variables, upgrading DSH versions, tests, linting, and the full desktop project map.

## Security and privacy

- **Local-first, isolated storage:** Desktop sessions, messages, scheduled tasks, and settings live locally in `novapath.sqlite`. Under the same user data directory, `dsh-profile/` holds NovaPath's isolated DSH state and `workspaces/<agentId>/` holds agent instructions and memory — completely separate from any standalone DSH installation.
- **Telemetry disabled by default:** [`dsh-bundles/novapath-host/cordis.patch.yml`](dsh-bundles/novapath-host/cordis.patch.yml) explicitly disables upstream DSH telemetry and DeepSeek account plugins (verified by `npm run dsh:upgrade-check`). Public iOS and Android builds also ship with client analytics disabled by default and guarded by automated open-source audits.
- **Permission controls, sandboxing & verified remote transfers:** Tool actions follow each session's permission preset (`read-only`, `workspace-write`, or full access) and interactive approvals on desktop or mobile. Electron renderers run with context isolation, sandboxing, and no Node.js integration. Mobile artifact caches are strictly isolated per account, space, session, and version, checked with ETag and SHA-256, and purged on sign-out or revocation.

## License

Distributed under the [MIT License](LICENSE). Include the full copyright and permission notice with copies. Third-party components retain their own licenses.

### Project origin

- **Upstream repository** [netease-youdao/LobsterAI](https://github.com/netease-youdao/LobsterAI)
- **Base branch** [`main`](https://github.com/netease-youdao/LobsterAI/tree/main)
- **Base commit** [`dca7079b85ad749b90d24ddbd526d1ed111640dc`](https://github.com/netease-youdao/LobsterAI/commit/dca7079b85ad749b90d24ddbd526d1ed111640dc)
