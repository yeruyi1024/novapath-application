# NovaPath 接口与调用位置

返回[地址和功能决策表](novapath.md)。以下路径默认挂在业务 API 域名下，`{id}` 表示动态值。门户、配置、第三方和本地地址单独注明。按客户端调用归纳，动态路由列出主要操作，完整参数以链接中的类型和请求构造为准。

## A1–A4 登录与账户

| 顺序 | 请求 | 客户端约定 |
|---|---|---|
| 1 | 读取本地配置 | 登录入口直接读取[当前环境的 loginUrl](../../src/shared/config/services.json)，未传地址时主进程也使用同一配置 |
| 2 | 浏览器打开登录页 | [浏览器入口](../../src/main/libs/authBrowserLogin.ts#L95)传 `source=electron`、`redirect_uri`、`state`。登录页需处理哈希路由参数，并保留回调中的 `return_to` |
| 3 | 本机 `GET http://127.0.0.1:{随机端口}/auth/callback` | 回传 `code` 和原 `state`。[回调监听](../../src/main/libs/authLocalCallbackServer.ts)默认 5 分钟，校验 state。成功后的浏览器跳转限于已配置的登录页来源和本地回环地址。另有[深链接回退](../../src/main/libs/authCallbackRouter.ts)，当前注册 `novapath://auth/callback?code=…`，要核对门户能否识别新协议 |
| 4 | `POST /api/auth/exchange` | [换票](../../src/main/main.ts#L9319)提交 JSON `{authCode}`，经 `withKeyfromBody` 补来源信息。成功要求 HTTP 成功且业务码为 0，数据结构见下 |
| 5 | `GET /api/user/profile`、`/api/user/profile-summary`、`/api/user/quota` | 个人资料、聚合信息和权益。[启动预热](../../src/main/libs/startupCacheWarmup.ts)还会读取模型目录。不能假定只在打开账号页时请求 |
| 6 | `POST /api/auth/refresh` | 提交 `refreshToken` 和来源信息。成功返回 `data.accessToken`，可轮换 `data.refreshToken`，未返回则保留旧值 |
| 7 | `POST /api/auth/logout` | 本地清理和远端注销分开处理，远端请求使用退出前的身份 |
| A4 | `GET /api/enterprise/context`、`GET /api/enterprise/identities`、`POST /api/enterprise/{id}/quota-requests` | [组织上下文与申请](../../src/main/enterpriseAccount/context.ts)。企业模式或企业订阅在换票后需要能解析企业上下文，否则登录流程会报错 |

换票成功响应示例采用虚构的个人账号，仅展示客户端字段形状。字段见[账户类型](../../src/renderer/store/slices/authSlice.ts)。`yid` 需稳定，换票的 `userId` 是字符串，资料接口的 `id` 是数字。额度还可携带 `mediaGenerationEntitled`、`shareEntitled`、`deploymentEntitled`。

```json
{
  "code": 0,
  "data": {
    "accessToken": "<access-token>",
    "refreshToken": "<refresh-token>",
    "user": { "yid": "example-user", "userId": "42", "nickname": "示例用户", "avatarUrl": null },
    "quota": {
      "planName": "示例计划", "subscriptionStatus": "free",
      "creditsLimit": 100, "creditsUsed": 10, "creditsRemaining": 90
    }
  }
}
```

[会话管理](../../src/main/libs/authSessionManager.ts)通过 `Authorization: Bearer …` 发起认证请求，遇到 401 时按会话状态刷新和重试。刷新返回 HTTP 401 或业务错误 40100、40101、41602 时按终止处理，临时失败另行处理。组织相关请求使用[账号头](../../src/shared/enterpriseAccount/constants.ts) `X-LobsterAI-Account-Mode`、`X-LobsterAI-Enterprise-Id`。模型等请求还涉及[能力和版本头](../../src/shared/providers/modelRuntimeProfiles.ts) `X-LobsterAI-Client-Capabilities`、`X-LobsterAI-Client-Version`。这些名称仍属于现有协议。

登录门禁可从[访问策略](../../src/main/libs/authAccessPolicy.ts)、[渲染端判断](../../src/renderer/services/authGate.ts)和[内置部署配置](../../resources/enterprise-config/manifest.json)核对。组织协议另见[企业版](2026-07-10-enterprise-edition.md)和[额度申请](2026-07-16-enterprise-quota-requests.md)。

## B1–B6 模型、语音与媒体

| 编号 | 接口 | 接入要点 |
|---|---|---|
| B1 | `GET /api/models/available`、`POST /api/models/{modelId}/resolve`、`GET /api/models/pricing-catalog` | [预设解析](../../src/main/libs/modelPresets.ts)、[虚拟模型路由](2026-10-16-virtual-model-routing.md)。区分可见模型、实际执行模型和展示价格 |
| B2 | `/api/proxy/{上游路径}`，例如 `POST /api/proxy/v1/chat/completions` | [代理](../../src/main/libs/openclawTokenProxy.ts)按请求拼接路径，需考虑流式响应、工具调用、取消和上游错误。直连供应商另见 E5 |
| B3 | `GET /api/usage/llm-traces/{traceId}`、`POST /api/usage/session-metadata` | [按追踪 ID 查用量](../../src/main/libs/coworkTurnUsage.ts#L448)，[同步](../../src/main/main.ts#L17310)提交 `sessionId, title, revision`。与使用统计开关分开核对 |
| B4 | `POST /api/desktop-tools/session-title`、`POST /api/desktop-tools/{translate或tts}`、`GET /api/desktop-tools/quota`、`GET /api/desktop-tools/translate/quota` | [标题](../../src/main/libs/sessionTitleGenerator.ts)、[翻译与朗读](../../src/main/desktopCompanion/languageToolClient.ts)。翻译存在设备身份路径 |
| B5 | `POST /api/asr/realtime/sessions`，然后连接返回的 WebSocket | [语音会话](../../src/main/ipcHandlers/asr/handlers.ts)还要核对返回地址的来源校验及音频协议 |
| B6 | `GET /api/media/default-policy`、`GET /api/media/{images或videos}/models` | [客户端媒体调度](../../src/main/main.ts#L7571)依据能力选择协议 |
| B6 | `POST /api/media/{images或videos}/generate`、`GET /api/media/{images或videos}/tasks/{id}`、`POST /api/media/videos/tasks/{id}/cancel`、`POST /api/media/images/watermark/erase` | 旧协议的生成、轮询、取消和去水印 |
| B6 | `POST /api/media/v2/tasks`、`GET /api/media/v2/tasks/{id}`、`POST /api/media/v2/tasks/{id}/cancel` | [持久化任务](../../src/main/main.ts#L8899)涉及 `Idempotency-Key`、重试和重启恢复 |

## C1–C5 市场、文件与发布

- **C1** 配置分发 GET 相对路径包括 `skill-store`、`kit-store`、`expert-store`、`mcp-marketplace`、`image-creation-examples`、`ppt-creation-examples`。除[目录地址](../../src/main/libs/endpoints.ts)外还要核对[安装来源限制](../../src/main/skills/marketplaceTrust.ts)和清单中的资源地址。
- **C2** [连接器](../../src/main/mcp/marketplaceOAuth.ts#L76)使用 `POST /api/connectors/{provider}/oauth/sessions`、同路径下的 `POST /claim`、`POST /cancel`。部分供应商走独立授权。网易邮箱 MCP [直接访问](../../src/shared/neteaseMail/constants.ts) `https://open.mail.163.com/api/mail/mcp`。
- **C3** [云文件列表](../../src/main/library/libraryCloudClient.ts#L324)使用 `GET /api/library/cloud-items`，见[列表协议](2026-08-17-library-cloud-items.md)。
- **C4** [分享客户端](../../src/main/libs/htmlShare/htmlShareClient.ts)以 `/api/html-shares` 为根。POST 根路径创建，`PUT /{id}` 更新，`PATCH /{id}/status`、`PUT /{id}/access-mode`、`DELETE /{id}/permanent` 管理作品。GET 子路径包括 `/source`、`/my`、`/quota`、`/{id}/analytics`、`/generated-videos/source`。POST 子路径包括 `/generated-videos` 和 `/generated-videos/resolve-legacy-source`。另有 `/api/publishing/trial-policy`。
- **C5** [站点管理](../../src/main/libs/site/siteClient.ts)以 `/api/sites` 为根。GET 列表、详情、`/{id}/analytics` 和 `/deployment-quota`，PATCH 标题和 `/{id}/access-status`，`PUT /{id}/access-mode`，`DELETE /{id}`。预留配额使用 `POST /deployment-quota/reservations` 和 `DELETE /deployment-quota/reservations/{id}`。
- **C5** [部署客户端](../../src/main/libs/shareDeployment/shareDeploymentClient.ts)使用 `POST /api/share-deployments/node`、`POST /api/share-deployments/static`，按 `/api/share-deployments/{id}` 查询部署，另有 `/persistence`、`/persistence/archive` 和 `/api/html-shares/{id}/deployment`。上传地址、最终访问域名和 API 地址可能不同。

## D1–D2 远控与移动端

- **D1** [桌面桥接](../../src/main/remote/remoteBridge.ts)按操作拼接 `/api/remote/v{版本}`，版本并存。主要分组有 `/capabilities`、`/devices/register`、`/connection-tickets` 和 WebSocket，设备设置、元数据、授权申请、会话和设备连接。同步涉及 `/sync/imports` 及分片、提交、终止，`/sync/batches`、`/sync/state`。命令涉及 `/devices/{id}/commands/claim`、`/commands/{id}/ack` 和状态核对。另查[附件传输](../../src/main/remote/remoteDesktopAssetUpload.ts)、[手机设备服务](../../apps/ios/Novapath/Remote/RemoteDeviceService.swift)、[手机会话服务](../../apps/ios/Novapath/Remote/RemoteSessionService.swift)。
- **D2** [iOS](../../apps/ios)、[Android](../../apps/android)还存在独立调用。云执行以 `/api/cloud/v1` 为根，包括 `/capabilities`、`/connection-tickets`、`/ws`、`/main-agent`、`/tasks`、`/runs/{id}`、`/assets/uploads`。另有 `/api/mobile/asr/recognize`、`/api/plans`、`/api/subscription`、`/api/payment/app/*`、`/api/iap/apple/*`、`/api/invoice/*`、`/api/user/usage-stats`、`/api/user/usage-conversations`、`/api/attribution/android/observation` 等。此处按仓库归组，各平台覆盖不同，未逐项验证 [Harmony](../../apps/harmony)。

## E1–E5 运营与独立外部依赖

| 编号 | 地址或接口 | 当前边界 |
|---|---|---|
| E1 | `GET /api/client-banners/{active、active-list、snapshot}?placement=…`、`GET /api/client-menu/account-more` | [广告 IPC](../../src/main/main.ts#L9736)和[菜单](../../src/main/ipcHandlers/accountMenuMore/handlers.ts)仍在。截图地址 `/portal?keyfrom=client_menu#/activity/penny?keyfrom=client_menu` 是外部页面，界面卸载不会删除服务端内容 |
| E1 | `GET /api/client-activities/slot`、`GET /api/client-activities/{code}/context`、`POST /api/client-activities/{code}/actions/{action}` | [活动客户端](../../src/main/libs/activity/activityClient.ts)分开处理活动位、状态与动作 |
| E2 | `GET /api/subscription-trial`、`POST /api/credits-reset-campaign/free-credits/claim`、`POST /api/purchase-offers/low-credit/activate` | [试用](../../src/main/ipcHandlers/subscriptionTrial.ts)、[优惠](../../src/main/main.ts#L9277)与[门户页面](../../src/renderer/services/endpoints.ts)的 `/pricing`、`/profile/detail`、`/invitation`、`/enterprise/profile/{id}` 分开 |
| E3 | `GET /api/client-updates/check`、配置分发 `update` 和 `update-manual`、官网 `/#/download-list` | [灰度更新](../../src/main/libs/appUpdateGrayClient.ts)与静态链接独立。另有 `services.staticPages` 下的 `m-download.html`、`novapath_service.html`、`privacy.html` 和 [IM 帮助页](../../src/shared/platform/constants.ts) |
| E4 | `https://rlogs.youdao.com/rlog.php`、`POST /api/feedback` | [统计地址](../../src/shared/analytics/constants.ts)、[主进程日志](../../src/main/libs/mainLogReporter.ts)、[反馈提交](../../src/main/feedback/feedbackIpc.ts)分别核对开关和数据范围 |
| E5 | 资源 CDN、`openapi.youdao.com`、模型厂商、网易 IM 与邮件等 | [电脑操作插件下载](../../src/shared/computerUse/constants.ts)、[专家资源](../../src/shared/agent/expertAssets.ts)、[模型供应商](../../src/shared/providers/constants.ts)、[独立决策模型](../../src/shared/decisionModel/endpoint.ts)。预置地址不代表默认启用。构建期 npm、DSH 和 Electron 下载也需与运行期服务分开评估 |

## 接入验收建议

1. 使用干净测试数据验证未登录门禁、浏览器取消、回调超时或 state 不符、正常换票、重启恢复、续期失败、退出及切换用户。旧安装单独验证。
2. 用个人和企业测试账号分别验证组织上下文、额度不足、模型不可用和权限变化。检查账户切换后缓存及任务归属。
3. 按决策表逐项测试保留功能，关闭的模块同时检查界面、启动预热、定时刷新、失败重试和浏览器跳转。用测试环境的请求记录核对实际目标域名。
