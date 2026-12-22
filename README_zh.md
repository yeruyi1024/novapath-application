[English](README.md) · 简体中文

# NovaPath

NovaPath 是一款开源 AI 桌面助手。你可以用自然语言让它处理工作目录中的文件、编辑 Office 文档、浏览网页或按计划执行任务。

## 完整能力一览

| 能力 | 说明 |
| --- | --- |
| **Cowork 会话** | 围绕本地项目执行长任务，实时展示进度、工具时间线与输入框上方内联审批坞，支持会话分叉、上下文自动压缩，以及可配置的权限预设（`read-only`、`workspace-write`、完全访问）。 |
| **原生移动端 App（iOS、Android 和 HarmonyOS）** | 基于 SwiftUI、Jetpack Compose 与 ArkUI 的原生移动客户端，通过 HTTPS / WebSocket 实现多设备切换、实时进度同步、远程审批、语音输入、SHA-256 校验产物下载与长图分享。 |
| **Office 与内容创作** | 原生实时编辑 `.docx`、`.xlsx`、`.pptx` 并支持 Agent 同步修改；同时提供向导式 PPT 创作、图片生成与原地编辑、Remotion 视频创作流程。 |
| **产物预览与分享** | 侧边栏实时预览 HTML、SVG、Mermaid、图片、视频、Markdown、代码、PDF、Office 文档与本地 Web 服务，支持一键生成分享链接。 |
| **内置浏览器与联网搜索** | Agent 可直接操控的应用内浏览器，支持多标签页、保存登录状态、通行密钥（Passkey / WebAuthn）、页面批注，并内置联网搜索能力。 |
| **电脑操控** | 桌面 GUI 自动化，让 Agent 操作原生桌面应用，支持 Windows x64 和 macOS 13 及以上版本。 |
| **多 Agent 与子 Agent 委派** | 创建拥有独立人设、模型、技能和工作目录的 Agent；从专家广场添加现成专家；支持派生子 Agent 与跨 Agent 委派（侧边栏可查看子 Agent 会话）；支持按渠道绑定不同 Agent。 |
| **技能与套件** | 提供岗位套件以及 Word、Excel、PPT、PDF、联网搜索、Remotion 视频、前端设计、股票研究、写作、IMAP/SMTP 邮件等内置技能，详见 [`SKILLs/`](SKILLs)。 |
| **DSH 插件与生态中心** | 在 **设置 → 插件** 中直接安装、启停或卸载 DeepSeek Harness 插件（由内置 `pnpm` 驱动），打开 DSH 生态视图，兼容官方实验能力（AgentTeam、Worktree、LiveShare、DeepSeek 对话导入）与内置 `dsh` CLI。 |
| **MCP 连接器** | 从市场添加本地（`stdio`）或远程（`Streamable HTTP` / `SSE`）MCP 服务，支持 OAuth 登录，并可为每个服务单独筛选开放的工具。 |
| **IM 渠道与斜杠命令** | 通过 NovaPath 内置的 DSH 渠道包支持微信、企业微信、钉钉、飞书/Lark、QQ、Telegram 和 Discord，支持统一斜杠命令（`/stop`、`/new`、`/model`、`/permission`、`/compact`、`/status`、`/help`）与多实例分 Agent 路由（Telegram / Discord 在英文界面下显示）。 |
| **定时任务** | 内置 SQLite 调度器（`LobsterScheduler`），提供开箱即用的任务模板、执行历史、独立工作目录，并支持将执行结果推送到 IM 渠道。 |
| **桌面悬浮球与语音输入** | 桌面常驻悬浮球，支持快速发起任务、截图提问以及划词翻译/朗读等快捷操作，同时内置语音输入（ASR）。 |
| **记忆** | Agent 通过本地 Markdown 工作区文件（`AGENTS.md`、`MEMORY.md`、`SOUL.md`、`USER.md` 及每日笔记）跨会话延续偏好；历史梦境日记可在记忆设置中查阅。 |
| **模型** | 登录后可使用 DeepSeek、Kimi、通义千问、GLM、MiniMax 等内置模型；也可填入 OpenAI、Anthropic、Gemini、xAI、OpenRouter、豆包、千帆、阶跃星辰、MiMo、Ollama、LM Studio 或任意 OpenAI 兼容接口的 API Key。 |
| **我的文件** | 跨会话汇总所有 Agent 生成的本地产物与已分享文件，在一处统一检索与管理。 |

## 试试这些任务

| 场景 | 示例指令 |
| --- | --- |
| 本地工具 | "我还在用 Excel 记录库存和销售，帮我做一个本地进销存系统，可以录入进货和销售，自动计算库存和利润，并能在浏览器打开。" |
| 数据分析 | "基于 `product-growth.xlsx` 做一个可视化看板，并总结主要增长原因。" |
| 汇报 PPT | "调研 AI Agent 市场格局，并把结论整理成一份演示文稿。" |
| 网页巡检 | "每天早上打开广告后台，检查消耗和转化是否异常，并总结可能原因。" |
| 文档筛选 | "把这个文件夹里的简历整理成筛选表，对照 JD 选出最匹配的人。" |
| 定时任务 | "每个工作日早上 9 点收集昨天的 AI 新闻，并发我一份简洁摘要。" |
| 手机远程派活 | *（出门在外用 iOS / Android）*"整理我工作区目录里本周的项目记录，生成一份 Word 周报草稿，发送前先等我审批。" |

## 工作原理

```mermaid
flowchart LR
  subgraph Mobile["移动端 App（iOS · Android · HarmonyOS）"]
    iOS["iOS 客户端<br/>SwiftUI · SQLite · Quick Look"]
    Android["Android 客户端<br/>Jetpack Compose · Material 3"]
    HarmonyOS["HarmonyOS<br/>ArkTS · ArkUI"]
  end

  subgraph Desktop["NovaPath 桌面端（macOS · Windows · Electron）"]
    UI["渲染进程<br/>React · Redux · Tailwind<br/>会话 · 产物 · Office 编辑器"]
    Main["主进程<br/>Cowork · SQLite · LobsterScheduler<br/>远程同步 · MCP/OAuth · 内置浏览器"]
    subgraph DshHost["内置 DeepSeek Harness"]
      DSH["DSH Agent 运行时"]
      HostBundle["@novapath/dsh-bundle<br/>宿主工具 · 权限守卫 · 桥接"]
      Channels["@novapath/dsh-channels<br/>IM 渠道驱动"]
    end
    UI <-->|"preload IPC"| Main
    Main <-->|"会话控制 · 配置 · 事件"| DSH
    DSH <--> HostBundle
    Main <-->|"收件 · 回复"| Channels
  end

  Mobile <-->|"HTTPS · WebSocket<br/>状态同步 · 远程审批 · 产物交付"| Main
  DSH --> Models["大模型服务<br/>内置 · 自有 Key · 本地模型"]
  HostBundle --> Tools["本地工具<br/>文件 · 终端 · MCP · 浏览器<br/>Office · 电脑操控 · DSH 插件"]
  Chat["聊天应用<br/>微信 · 企微 · 飞书 · 钉钉 …"] <--> Channels
```

- **Cowork（桌面产品层）：** 负责会话、消息、权限预设、产物预览、Office 编辑器桥接、SQLite 定时调度（`LobsterScheduler`）、MCP OAuth、手机远程同步与 IM 绑定。
- **[DeepSeek Harness（DSH）](https://github.com/deepseek-ai/deepseek-harness)：** 以离线完整的内置运行时运行 Agent（`@deepseek-ai/dsh`，版本锁定在 [`package.json`](package.json)）。NovaPath 在 [`dsh-bundles/`](dsh-bundles) 下叠加了两个自研 Cordis Bundle：
  - `novapath-host`（`@novapath/dsh-bundle`）：模型 / 联网搜索 / MCP 桥接、人设与记忆作用域隔离、渐进式工具披露、权限审批守卫、多 Agent 委派、运维 RPC 以及遥测禁用保护。
  - `novapath-channels`（`@novapath/dsh-channels`）：微信、企业微信、钉钉、飞书/Lark、QQ、Telegram、Discord 渠道驱动及统一斜杠命令。
- **移动端远控协议：** `apps/ios`、`apps/android` 与 `apps/harmony` 通过 HTTPS 与 WebSocket 协商支持的数据投影版本与设备能力（详见 [`apps/ios/docs/remote-control.md`](apps/ios/docs/remote-control.md)），实现分会话实时订阅、远程审批与带 SHA-256 校验的产物传输，同时确保所有工具调用仍在你的电脑本地受控执行。
- **进程沙箱隔离：** Electron 渲染进程启用了上下文隔离和沙箱，只能通过 preload IPC 桥与主进程通信。

### 仓库结构

```text
novapath/
├── src/                # 桌面端源码（Electron 主进程、Preload、React/Redux 渲染进程、跨进程共享类型）
├── apps/
│   ├── ios/            # 原生 iOS 客户端（Swift / SwiftUI / SQLite）
│   ├── android/        # 原生 Android 客户端（Kotlin / Jetpack Compose / Material 3）
│   └── harmony/        # 原生鸿蒙客户端（ArkTS / ArkUI / C++）
├── dsh-bundles/        # 自研 DSH Cordis Bundle（@novapath/dsh-bundle 与 @novapath/dsh-channels）
├── SKILLs/             # 内置技能集合（Office、PDF、Remotion 视频、邮件、调研等）
├── scripts/            # 锁定版本 DSH 运行时构建脚本、版本化补丁与安装包打包链路
├── specs/              # 功能、重构与修复设计文档
└── tests/              # 打包门禁、运行时校验与集成测试
```

## 从源码构建

### 桌面端（macOS & Windows）

**环境要求：** Node.js `>=24.22.3 <25`、npm `>=11.17.0 <12`、Git 和 `tar`。（`.npmrc` 启用了 `engine-strict=true`，其他版本的 Node.js 或 npm 会在安装时报错；旧版 npm 可运行 `npm install -g npm@11.17.0` 升级。）

```bash
npm ci

# 自动校验 DSH 运行时，缺失或不匹配时先重建，再启动 Electron
npm run electron:dev
```

- 无需全局安装 `pnpm`（DSH 运行时构建会自动打包 `package.json` 锁定的 `pnpm`）；`better-sqlite3` 自带预编译 N-API 二进制文件，Windows 下执行 `npm install` 或 `electron:dev` 不需要 Visual Studio C++ Build Tools。
- 在已有本地仓库拉取 DSH 升级后，请先确认 Node.js 满足 `>=24.22.3 <25`，再重新执行 `npm install`（或 `npm ci`）使 `electron` 与 `package.json` 锁定版本一致（该版本提供 DSH 实际运行的内置 Node.js）；随后 `npm run electron:dev` 会自动重建 `vendor/dsh-runtime/current`。
- 可用 `DSH_NPM_REGISTRY=<地址>` 覆盖拉取 `@deepseek-ai/dsh` 的 npm registry，用 `DSH_FORCE_BUILD=1` 强制重建运行时。
- 调整运行时或补丁后，可依次执行验证：`npm run dsh:runtime:verify` · `npm run dsh:upgrade-check` · `npm run dsh:e2e`。

### iOS 客户端（`apps/ios`）

**环境要求：** 带 **iOS 27.1 或更新 SDK** 的 Xcode（已使用 Xcode 27.2 验证，应用最低支持 **iOS 15.0+**）、Ruby 和 Bundler（`1.17.2` / CocoaPods `1.12.1`）。

```bash
cd apps/ios
bundle install --path vendor/bundle
LOBSTER_BUILD=public bundle exec pod install --deployment
open Novapath.xcworkspace
```

在 Xcode 中选择 `Novapath` Scheme 与已安装的 iOS 模拟器后点击 **Run**。真机签名（`Config/Local.xcconfig`）、`NovapathTests` 单元测试、Duo 折叠适配检查与开源提交审计详见 [`apps/ios/README_zh.md`](apps/ios/README_zh.md)。

### Android 客户端（`apps/android`）

**环境要求：** Android Studio、JDK 17 或 21、Android SDK Platform 36，以及 **Android 7.0（API 24）及以上** 的模拟器或真机。

```bash
cd apps/android
./gradlew -Plobster.build=public :app:assembleDebug :app:testDebugUnitTest
```

生成的调试包位于 `app/build/outputs/apk/debug/app-debug.apk`，也可在 Android Studio 中直接打开 `apps/android` 运行 `app` 配置。配置自定义测试接口（`LOBSTER_TEST_API_ORIGIN`）、设备测试与开源文件审计详见 [`apps/android/README_zh.md`](apps/android/README_zh.md)。

### HarmonyOS 客户端（`apps/harmony`）

使用 DevEco Studio 打开 [`apps/harmony`](apps/harmony)，同步后构建 `entry` 模块。环境配置与测试命令见[鸿蒙构建指南](apps/harmony/README_zh.md)。

### 打包桌面端安装程序

请在与目标操作系统和架构一致的机器上打包，确保原生依赖匹配；构建产物输出到 `release/`。在 Windows 上，`dist:win` 还会编译打过补丁的 `selection-hook` 原生模块（`build:selection-hook`），需要安装 Visual Studio C++ Build Tools（“使用 C++ 的桌面开发”）。

```bash
npm ci
npx rimraf dist dist-electron

# 无开发者证书时，仅用于本机测试，不提交公证
NOVAPATH_ADHOC_SIGN=1 CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac:arm64

npm run dist:mac:arm64   # macOS Apple 芯片（.dmg）
npm run dist:mac:x64     # macOS Intel 芯片（.dmg）
npm run dist:win         # Windows x64 完整离线 NSIS 安装包（.exe）
```

<details>
<summary>Windows 渠道包、在线安装器与打包流水线说明</summary>

Windows 渠道包与在线安装器（基于同一条 `dist:win` 链路）：

```bash
# 指定渠道的完整离线安装包
npm run dist:win:channel -- --keyfrom <渠道> [--silent]

# 轻量在线安装器（stub，安装时从 CDN 下载 .nsis.7z 主包）
npm run dist:win:web -- --keyfrom <渠道> [--silent] [--pkg-base-url <CDN 目录> | --pkg-url <主包地址>]
```

打包方案说明：

- **自包含 DSH 运行时：** `scripts/build-dsh-runtime.cjs` 直接拉取 `package.json` 锁定的 `@deepseek-ai/dsh` npm 包（无需再维护同级源码仓库），按目标平台和架构安装生产依赖及锁定版本的 `pnpm`（`package-manager/pnpm`，供用户安装 DSH 插件），应用 `scripts/dsh-patches/<dsh.version>/` 下的版本化补丁，裁剪 NovaPath 已原生替代的重型依赖（`libreoffice-kit-*`、`sherpa-onnx-*`），并缓存在 `vendor/dsh-runtime/<target>`（目标、版本与补丁哈希一致时自动复用）。
- **macOS（`.dmg`）：** 将 `dsh-runtime/`、`dsh-bundles/`、`SKILLs/` 及可选的 `computer-use/` 打入 `Contents/Resources/`；`afterPack` 会清理运行时目录中的 `node_modules/.bin` 软链接以兼容代码签名，`dist:mac:arm64` 打包前还会自动执行 `dsh:upgrade-check`。
- **Windows（NSIS `.exe` 与 `nsis-web`）：** 先经 `predist:win` 构建 `win-x64` 运行时，执行 `verify:installer-patches` 门禁（校验 `patches/app-builder-lib+*.patch`），构建 `selection-hook` 与便携版 Windows Python 3.11 运行时（`setup:python-runtime`），再将 `dsh-runtime/`、`dsh-bundles/`、`SKILLs/`、`python-win/` 合并打包为单个 `win-resources.tar`，安装阶段由 `unpack-dsh-resources.cjs` 高速解压。如需在无系统 Git 的环境下支持 Git 源 DSH 插件安装，可额外准备便携 Git（`npm run setup:mingit`）。
- **独立运行时分发包：** 可通过 `npm run dsh:runtime:pack`、`npm run dsh:runtime:url` 和 `npm run dsh:runtime:verify-urls` 生成并登记 `package.json` 中的 `dsh.runtimes` CDN 分发包。

</details>

更多细节（离线/私有源环境变量、升级 DSH 版本、测试与 Lint、桌面端完整项目地图）请参阅 [CONTRIBUTING_zh.md](CONTRIBUTING_zh.md)。

## 安全与隐私

- **本地优先、数据隔离：** 桌面会话、消息、定时任务与配置保存在应用数据目录的 `novapath.sqlite` 中；同目录下的 `dsh-profile/` 保存 NovaPath 专用的 DSH 状态，`workspaces/<agentId>/` 保存 Agent 指令与记忆，与用户独立安装的 DSH 完全隔离。
- **默认禁用遥测：** [`dsh-bundles/novapath-host/cordis.patch.yml`](dsh-bundles/novapath-host/cordis.patch.yml) 显式禁用了所有上游 DSH 遥测与 DeepSeek 账号插件（由 `npm run dsh:upgrade-check` 自动门禁校验）；公开版 iOS / Android 构建同样默认关闭客户端行为统计，并受自动化开源审计门禁保护。
- **权限控制、沙箱隔离与可校验的远程传输：** 工具调用遵循会话权限预设（`read-only`、`workspace-write`、完全访问）及桌面端 / 移动端交互审批；Electron 渲染进程启用上下文隔离与沙箱，禁用 Node.js 集成；移动端产物缓存按账号、空间、会话与版本严格隔离，下载校验 ETag 与 SHA-256，并在退出登录或撤销授权时自动清理。

## 许可证

项目采用 [MIT 许可证](LICENSE)。分发副本时请保留完整的版权和许可声明。第三方组件沿用各自的许可证。

### 项目来源

- **上游仓库** [netease-youdao/LobsterAI](https://github.com/netease-youdao/LobsterAI)
- **基准分支** [`main`](https://github.com/netease-youdao/LobsterAI/tree/main)
- **基准提交** [`dca7079b85ad749b90d24ddbd526d1ed111640dc`](https://github.com/netease-youdao/LobsterAI/commit/dca7079b85ad749b90d24ddbd526d1ed111640dc)
