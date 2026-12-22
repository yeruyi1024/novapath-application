# NovaPath 桌面端账号与模型 API

[OpenAPI 3.0.3 接口定义](novamaas-openapi.yaml)

范围为个人账号登录、资料与额度、内置模型、推理和用量。下表列出 NovaPath 当前使用的 13 条业务 API，路径相对于业务 API 基址。字段来自客户端发送的请求和消费的响应。**当前客户端仍读取积分字段**，下文保留原字段名与类型，未定义服务端的价格、货币或扣费规则。

## 浏览器登录参数

桌面端打开登录**前端页面**，URL 参数见下表。页面不计入业务 API。

| URL 参数 | 类型 | 客户端行为 |
|---|---|---|
| source | string | 固定为 `electron` |
| redirect_uri | string | 客户端生成的完整回跳地址，可能自带查询参数 |
| state | string | 本次登录生成的随机值 |

正常流程中，浏览器跳回传入的 `redirect_uri`，保留已有参数并附带 `code` 和原 `state`。桌面端校验通过后，把 `code` 作为 `authCode` 提交换票。备用登录链接只附加 `source`。若登录页使用哈希路由，参数位于哈希路由的查询串中。

源码见[打开登录页](../../src/main/libs/authBrowserLogin.ts#L95)和[换票调用](../../src/renderer/services/auth.ts#L767)。

## 1. 请求与响应总表

Bearer 表示 `Authorization: Bearer <accessToken>`。除推理外，POST 正文使用 JSON。常规业务响应为 `{code:number, message?:string, data:T}`，成功时 `code = 0`。表格最后一列列出 T 或客户端实际读取的结果。`?` 表示可选。

| 方法和路径 | Bearer | 请求参数 | 成功响应 |
|---|---|---|---|
| `POST /api/auth/exchange` | 无 | Body：authCode:string、来源字段 | Session |
| `POST /api/auth/refresh` | 无 | Body：refreshToken:string、来源字段 | accessToken:string、refreshToken?:string |
| `POST /api/auth/logout` | 有 | Body：来源字段 | 客户端不读取响应体 |
| `GET /api/user/profile` | 有 | 无 | Profile |
| `GET /api/user/quota` | 有 | 无 | Quota |
| `GET /api/user/profile-summary` | 有 | Query：来源字段 | Summary |
| `GET /api/models/available` | 有 | 模型请求头，部分调用带来源查询参数 | Model[] |
| `GET /api/models/pricing-catalog` | 无 | Accept: application/json，无查询参数 | Prices |
| `POST /api/models/{modelId}/resolve` | 有 | 模型请求头，Path：modelId，Body：sessionId:string、requiresImage:boolean | ResolvedModel |
| `POST /api/proxy/v1/chat/completions` | 有 | 模型请求头、推理请求头、OpenAI 消息 | 原生 JSON 或 SSE |
| `POST /api/proxy/v1/messages` | 有 | 模型请求头、推理请求头、Anthropic 消息，Query 可带 beta | 原生 JSON 或 SSE |
| `GET /api/usage/llm-traces/{traceId}` | 有 | Path：traceId，Query：since、mediaTaskIds?、来源字段 | Usage |
| `POST /api/usage/session-metadata` | 有 | Body：sessionId:string、title:string、revision:integer | HTTP 成功且 JSON 中 code 为 0 |

**来源字段**均为字符串，直接放在请求正文或查询串顶层。客户端构造 `firstKeyfrom`、`latestKeyfrom`、`version`，有值时附加 `uuid`（安装标识）、`userId`（优先取 yid）。查询串省略空值。见[参数构造](../../src/main/main.ts#L6206)。

**模型请求头**包括 `X-LobsterAI-Client-Version`（应用版本）和 `X-LobsterAI-Client-Capabilities`（逗号分隔的[客户端能力标识](../../src/shared/providers/modelRuntimeProfiles.ts)）。

## 2. 账号响应

| 对象 | 字段 |
|---|---|
| Session | accessToken:string、refreshToken:string、user:User、quota:Quota |
| User / Profile | yid:string、nickname:string、avatarUrl:string 或 null、accountMode?:string |
| User 换票附加字段 | userId?:string、phone?:string 或 null |
| Profile 资料附加字段 | id?:integer、status?:integer |
| Quota | planName:string、subscriptionStatus:string、creditsLimit:number、creditsUsed:number、creditsRemaining:number |
| Quota 可选字段 | hasPaidCredits、mediaGenerationEntitled、shareEntitled、deploymentEntitled 均为 boolean，accountMode 为 string |
| Summary | id:integer、nickname:string、avatarUrl:string 或 null、totalCreditsRemaining:number、creditItems:CreditItem[] |
| Summary 可选字段 | availableResetCount:integer、availablePromoSubscriptionCount:integer、creditsResetCampaign:object |
| CreditItem | type:string、label:string、creditsRemaining:number、expiresAt:string 或 null |

换票响应示例，数值只用于说明现有字段类型。

```json
{"code":0,"data":{
  "accessToken":"<access-token>","refreshToken":"<refresh-token>",
  "user":{"yid":"example-42","userId":"42","nickname":"示例用户","avatarUrl":null},
  "quota":{"planName":"示例","subscriptionStatus":"active","creditsLimit":100,"creditsUsed":10,"creditsRemaining":90}
}}
```

[换票](../../src/main/main.ts#L9319)后会直接读取 `data.quota.subscriptionStatus`。个人账号常见状态为 free、active。刷新未返回新 refreshToken 时保留旧值。刷新接口返回 HTTP 401 或业务码 40100、40101、41602 时，[客户端会话管理](../../src/main/libs/authSessionManager.ts)按会话终止处理。退出请求使用清理前的 accessToken。详见[账号字段](../../src/renderer/store/slices/authSlice.ts)与[退出调用](../../src/main/main.ts#L9842)。

## 3. 模型与价格目录

`/api/models/available` 的 data 直接为数组。模型类型见[目录定义](../../src/renderer/services/auth.ts#L139)。

| Model 字段 | 类型 |
|---|---|
| modelId、modelName、provider、apiFormat | string |
| accessible、busy、agenticReady、supportsToolCalling、supportsImage、supportsVideo、supportsThinking、explicitContextCache | 可选 boolean |
| description、restrictionHint | 可选 string |
| contextWindow、maxTokens、contextWindowOptions | 可选 integer、integer、integer[] |
| costMultiplier、moreModel | 可选 number、boolean |
| thinkingConfig | 可选对象，含 defaultLevel:string 和 options 数组，每项含 level:string、openclawLevel:string |
| presetId | 可选，客户端识别 balanced、ultimate |
| runtimeProfile、requestCapabilities、customTag | 可选扩展字段 |
| limitedFree、limitedFreeActive、subscriptionPriority | 可选 boolean |
| limitedFreeStartAt、limitedFreeEndAt | 可选 string 或 null |

[预设解析](../../src/main/libs/modelPresets.ts#L33)只在选择预设时触发。balanced 对应路径参数 yd-fast，ultimate 对应 yd-ultra。ResolvedModel 是单个模型对象，客户端校验 modelId 非空、apiFormat 为 openai 或 anthropic、accessible 不为 false。

[价格目录](../../src/main/main.ts#L9894)当前用匿名 GET 读取。Prices 包含可选的 textModels、imageModels、videoModels 数组。textModels 元素的字段均可选，包含 modelId、modelName、provider、providerLabel、description、capabilities，以及上下文、思考、图片支持、costMultiplier 和展示标签等。完整类型见[价格字段](../../src/renderer/services/auth.ts#L99)。目录报价和本轮用量是两个独立响应。

## 4. 推理请求与响应

[桌面代理](../../src/main/libs/openclawTokenProxy.ts#L858)将规范化后的请求路径拼到 `/api/proxy` 后面。下表是[客户端测试覆盖的两种路径](../../src/main/libs/openclawTokenProxy.test.ts#L1416)。请求可含模型协议扩展字段，响应不加常规业务包装。

| 项目 | chat/completions | messages |
|---|---|---|
| 请求必填 | model:string、messages:array | model:string、messages:array、max_tokens:integer |
| 消息 | role、content，可带 tool_calls、tool_call_id | role、content，内容块可含 tool_use、tool_result |
| 常见可选参数 | stream、temperature、top_p、tools、tool_choice、max_tokens、max_completion_tokens、stream_options、reasoning_effort、response_format、stop | stream、temperature、top_p、tools、tool_choice、system、thinking、stop_sequences、metadata |
| JSON 响应 | id、object、created、model、choices[].{index,message,finish_reason}、usage.{prompt_tokens,completion_tokens,total_tokens} | id、type、role、model、content[]、stop_reason、stop_sequence、usage.{input_tokens,output_tokens} |
| SSE | choices[].delta 增量，结束标识为 `data: [DONE]` | message_start、content_block_start/delta/stop、message_delta、message_stop |

[推理附加请求头](../../src/main/libs/openclawTokenProxy.ts#L1628)按上下文携带，类型均为字符串。

| Header | 内容 |
|---|---|
| traceparent | W3C 追踪上下文 |
| x-lobster-session-id / x-lobster-turn-id | 会话 ID、轮次标识 |
| x-lobster-user-message | 用户输入摘要，最多 200 个字符，经 encodeURIComponent 编码 |
| x-lobster-model-preset | 预设标识 |

代理响应头 `X-Lobster-Trace-Id` 是客户端读取的服务端请求标识。

## 5. 轮次用量与标题

[用量请求](../../src/main/libs/coworkTurnUsage.ts#L439)的 traceId 为 32 位小写十六进制字符串，since 为本轮开始的 Unix 毫秒整数，mediaTaskIds 为可选的逗号分隔任务 ID 字符串。

| Usage 字段 | 类型与读取方式 |
|---|---|
| traceId、billingScope、models | string、string、string[] |
| requestCount、failedRequestCount | integer |
| creditsUsed、displayCreditsUsed | number、可选 number |
| uncachedInputTokens、cacheReadTokens、cacheWriteTokens、outputTokens | integer。客户端把前三项相加计算输入量，再加输出量计算总量 |
| inputTokens、totalTokens、firstRequestAt、lastRequestAt | 汇总数和毫秒时间，可选 |
| modelUsage、mediaPending | 可选分项数组、boolean |

[标题同步](../../src/main/main.ts#L17310)正文的 revision 为毫秒整数。客户端[只校验 HTTP 成功和 code 为 0](../../src/main/libs/usageTitleSync.ts#L68)，不读取 data。用量解析详见[轮次字段](../../src/shared/cowork/llmTurnUsage.ts#L324)。
