# dsh-pkulaw

把[北大法宝（PKULaw）MCP](https://mcp.pkulaw.com)接入 DeepSeek Harness。安装后模型可以直接调用
法宝工具（形如 `mcp__law-keyword__*`、`mcp__case-semantic__*`）检索法规、法条、司法案例、
检察文书、行政执法文书、法规沿革，并核验引注，回答里附法宝原文链接。

## 安装

已发布到 npm（`dsh-pkulaw`），装进任意 profile：

```bash
dsh plugin --profile <profile> add dsh-pkulaw
```

`dsh plugin` 把参数原样转给 profile 目录下的 pnpm，所以也接受版本号、`github:`、`file:`
这些写法。装完重启 DSH，把包名加进 profile `package.json` 的 `dsh.profile.bundles`
数组（插件管理页的开关也可），然后在**插件 → dsh-pkulaw** 里填 Token（见下）。

本地开发时同一份代码直接装仓库路径：

```bash
dsh plugin --profile <profile> add <本仓库路径>
```

## 接入方式

插件按官方「通用接入模式」（[接入指南](https://mcp.pkulaw.com/docs?doc=mcp-integration)）
的形态工作：一个 Access Token、一套网关 `https://apim-gateway.pkulaw.com`、每个服务一个
Streamable HTTP 端点。插件把这些端点固化成内置目录，通过 `ctx.mcpManager.register()`
登记成 DSH 的一等 MCP 服务器，因此工具名、连接状态、重启与探活都沿用 DSH 的 MCP 机制。

| 服务 id | 产品 | 网关路径 | 工具 |
|---|---|---|---|
| `law-keyword` | 检索法律法规-关键词 | `/mcp-law/mcp` | `search_laws_by_keyword`、`search_law_articles_by_keyword` |
| `law-semantic` | 检索法律法规-语义 | `/mcp-law-search-service/mcp` | `search_laws`、`search_law_articles` |
| `law-article` | 精准查找法条-关键词 | `/mcp-fatiao/mcp` | `get_law_article`、`get_law_articles_by_range` |
| `case-semantic` | 检索司法案例-语义 | `/mcp-case-search-service/mcp` | `search_cases` |
| `case-keyword` | 检索司法案例-关键词 | `/mcp-case/mcp` | `search_cases_by_keyword` |
| `case-number` | 案号识别与溯源 | `/case_number_recognition/mcp` | `recognize_case_numbers` |
| `law-recognition` | 法条识别与溯源 | `/law_recognition/mcp` | `recognize_law_citations` |
| `citation-check` | 修正生成幻觉-法条 | `/pku_citation_validator/mcp` | `verify_law_citations` |
| `doc-link` | 法宝超链 | `/add-doc-link/mcp` | `add_law_links` |
| `law-history` | 法规与法条沿革 | `/pkulaw-statute-history/mcp` | `list_law_versions`、`list_related_legal_materials`、`get_law_article_history`、`diff_law_article_versions` |
| `procuratorate` | 检索检察文书 | `/pkulaw-procuratorate-doc/mcp` | `search_procuratorate` |
| `enforcement` | 检索行政执法 | `/pkulaw-enforcement-doc/mcp` | `search_enforcement` |
| `account` | 积分与开通 | `/pkulaw-account/mcp` | `get_points_balance`、`list_entitlements`、`get_points_usage` |
| `feedback` | 问题反馈 | `/pkulaw-feedback/mcp` | `submit_feedback` |

目录里 13 个业务端点都实测过（`account` 服务没有公开文档页，未做该实测）：不带凭据请求会返回
`401 {"code":"900902","message":"Missing Credentials"}`，说明路径存在且只接受
`Authorization: Bearer` 鉴权。工具名以官方 `@pkulaw/mcp-cli`（0.4.0）的契约测试为准；
线网会更新，实际以接口返回的 `tools/list` 为准。

## 获取 Token

1. 打开 <https://mcp.pkulaw.com/console/apps>，创建应用；
2. 在「获取 Token」页生成 Access Token（MCP 与 CLI 共用同一个）；
3. 在同一页开通需要的能力——只用会被调用的服务，没用到的可以关掉，省积分。

## 在插件设置页填 Token

装好后打开**插件 → dsh-pkulaw → 详情页**，描述与行列表之间有一栏「Access Token」：

- 输入框里的 Token 只会被写进 **DSH 凭据存储**，不写插件配置，保存后不再回显，
  只显示 `pkulaw_****wxyz` 这样的掩码；
- 点「保存 Token」时会立刻用第一个服务探活一次，所以当场就能知道 Token 到底有没用，
  不用等模型下一次调用才失败；
- 「删除 Token」只删凭据存储里的值，同名环境变量（如果有）会重新生效；
- 凭据只读的 profile 会把输入框和按钮置灰，并提示改用环境变量。

插件不碰明文：浏览器半侧只调 Host 的 `ctx.remote.pkulawTerminal`
（`status` / `saveToken` / `clearToken`），Token 单向送出，回执里只有
「有没有、来自哪一层、能不能写、探活结论」。

## 配置

Token 不写进插件配置。插件只为每个服务器生成
`Authorization: ${credential:PKULAW_MCP_TOKEN}` 模板，由 mcp-client 在每次连接时解析，
并把解析出的值登记为秘密：失败诊断和网关回显里的 Token 会显示成 `[redacted]`。

凭据引用的解析顺序是 **DSH 凭据存储 → 同名环境变量**，两条路的生效时机不同：

- 写进 **DSH 凭据存储**：凭据更新通知一到就重连，无需重启；控制台轮换 Token 后同样自动重连。
- 只写 **同名环境变量**（`PKULAW_MCP_TOKEN`）：进程启动时才读，需要重启 DSH 才生效。

`cordis.patch.yml` 里的可选项：

```yaml
- id: pkulaw
  name: dsh-pkulaw
  config:
    enabled: true                        # 总开关
    credentialRef: PKULAW_MCP_TOKEN      # 凭据引用名，也是环境变量名
    promptGuidance: true                 # 是否在系统提示词里写接入状态与检索约定
    language: auto                       # auto / zh / en
    toolCallTimeoutMs: 90000             # 单次工具调用超时
    servers: {}                          # 按服务覆盖，见下
```

`servers` 支持三种覆盖，键既可以是上表的服务 id，也可以是官方 mcp.json 里的原始键
（如 `pkulaw-law-search`）：

```yaml
    servers:
      case-semantic: { enabled: false }                       # 关掉一个服务
      law-keyword: { url: https://test-apim-gateway.pkulaw.com/mcp-law/mcp }  # 换网关
      my-extra: { url: https://example.test/mcp }             # 目录外的服务也能量
```

## 状态与失败形态

- **没有 Token**：插件照常激活，但不连网、不注册任何工具。系统提示词会写明凭据引用名与
  Token 获取入口，并要求模型不得编造法条、案号或法宝链接。
- **正在连接**：提示词让模型尝试调用，调用失败就如实说「服务未连上」，而不是改用记忆作答。
- **Token 失效**：服务器进入重连→失败；提示词会列出这些服务、对应的工具不可用，并提示可能是
  Token 无效或过期，错误信息里不含 Token。
- **单个服务连不上**：只有那一个服务缺席，其余服务照常工作；提示词按「产品名（服务名，状态）」列出。
- **已在别处手配同名服务**：`mcpManager.register()` 对重名会报错，插件不会顶掉你的配置；
  它会跳过这些服务，并在提示词里说明「这几个服务由其他配置提供」，而不是把状态说成本插件已接入。

## 已知限制

- 插件不实现 OAuth：法宝走静态 Bearer Token，这也是官方文档的方式。
- 每次调用扣积分，插件不替你省钱，只在提示词里要求模型先关键词再语义、并按需查余额。
- 沿革、关联材料等结果为「空」只表示法宝库里没有记录，插件不会替它推断成「没有修订」。
- 插件只登记服务器与状态提示，不改动模型可见的工具名：DSH 统一按
  `mcp__<服务名>__<工具名>` 暴露，服务名就是上表的服务 id（如 `mcp__law-keyword__search_laws_by_keyword`）。
- 上面「状态与失败形态」里的所有提示词约束，只在 `promptGuidance: true`（默认）时生效；
  关掉它，模型仍然能调用工具，但不再被告知接入状态、成本、条号/施行日期、可信级别与
  「不得编造」这些规则。

## 开发

```bash
npm install --no-save @deepseek-ai/schemastery   # 运行时由 DSH 提供，测本地自己装
node --test tests/plugin.test.js                 # 31 项
```

浏览器半侧在 `client/index.js`，由 `package.json` 的 `dsh.client` 与
`exports["./client"]` 登记；它不 import 任何 Harness 客户端包，控件与样式都自带。
Host 半侧的 Token 表单端点写在 `index.js` 的 `PkulawTerminal`：这是纯 JS 包，
用不了 `@Remote` 装饰器（DSH 不转译插件源码），所以原型上的 marker 由
`markRemoteMethod()` 写出，形状与装饰器一致。