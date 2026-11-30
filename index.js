/**
 * 北大法宝（PKULaw）MCP 接入。
 *
 * 官方「通用接入模式」给出的就是一份 `mcp.json`：
 *
 * ```json
 * { "mcpServers": { "pkulaw-law-search": { "url": "https://.../mcp-law-search-service",
 *     "headers": { "Authorization": "Bearer YOUR_ACCESS_TOKEN" } } } }
 * ```
 *
 * 本插件把这份 JSON 固化成内置目录（{@link PKULAW_SERVERS}），通过
 * `ctx.mcpManager.register()` 把每个服务登记成一等 MCP 服务器，工具名因此是
 * 通用的 `mcp__<serverName>__<tool>` 形态，而服务器状态、重启、探活仍然由
 * DSH 的 MCP 管理器统一管理，不另起一套。
 *
 * Token 不进配置：`credentialRef` 只保存凭据引用名，运行时解析后作为
 * `${credential:…}` 模板交给 mcp-client 展开并开启脱敏，因此
 * 1) 配置里读不到 Token；2) 失败诊断与网关回显里的 Token 会被替换成 `[redacted]`；
 * 3) 控制台里轮换 Token 后，只要凭据更新通知到达就会自动重连。
 *
 * 插件设置页的 Token 表单走本文件的 {@link PKULAW_HOST_METHODS}：浏览器半侧
 * 只负责输入框与回显，真正的读写都落在 Host 这里，Token 由凭据服务保存，
 * 从不进入插件配置，也从不回传给页面。
 *
 * @module dsh-pkulaw
 */

import z from '@deepseek-ai/schemastery'
import { PKULAW_SERVERS, buildServerPlan, planDiagnostics } from './lib/servers.js'

/** Cordis 诊断里显示的插件名。 */
export const name = 'dsh-pkulaw'

/**
 * Cordis 服务依赖。
 *
 * `mcpManager` 承载服务器登记与状态，`systemPrompt` 承载接入状态提示，
 * `credentials` 是设置页 Token 表单唯一的写入口。
 */
export const inject = ['mcpManager', 'systemPrompt', 'credentials']

/** 设置页「获取 Token」按钮打开的地址。 */
export const TOKEN_CONSOLE_URL = 'https://mcp.pkulaw.com/console/apps'

/** 一次探活（只取首屏工具清单）的预算，用来在保存后立刻给出真实结论。 */
export const PROBE_TIMEOUT_MS = 15_000

/**
 * 浏览器半侧可以调用的 Host 方法名。
 *
 * 这里列出的是 **Remote 端点**，即 `client/index.js` 里
 * `ctx.remote.pkulawTerminal.status()` 之类调用的后半截：方法名与
 * {@link PKULAW_REMOTE_METHODS} 的键、以及下面 `PKULAW_REMOTE` 里的
 * `pkulawTerminal/<方法>` 必须逐字一致，改一处要改三处。
 */
export const PKULAW_HOST_METHODS = {
  status: 'status',
  saveToken: 'saveToken',
  clearToken: 'clearToken',
}

/** 默认凭据引用名。 */
export const DEFAULT_CREDENTIAL_REF = 'PKULAW_MCP_TOKEN'

/** 提示词段名。 */
export const PROMPT_SECTION = 'dsh-pkulaw'

/**
 * 设置页 Token 表单所在的 Remote 命名空间。
 *
 * 浏览器半侧读的是 `ctx.remote.pkulawTerminal`；Host 侧由同名 Cordis 服务
 * （`@Remote` 标记的方法）应答，Host 的 Typert 网关按 `<命名空间>/<方法>`
 * 派发。命名空间用两段式前缀，避免和将来别的插件抢同一个词。
 */
export const PKULAW_REMOTE_NAMESPACE = 'pkulawTerminal'

/**
 * 一份工具的命名说明。
 *
 * DSH 把 MCP 工具统一命名成 `mcp__<serverName>__<tool>`，服务器名是每个服务
 * 自己的 id（`law-keyword`、`case-semantic`…），不是 `pkulaw`。所以已接入时
 * 要按前缀描述，不能写成一个具体的工具名，否则模型会调用不存在的工具。
 */
const TOOL_PATTERN = '`mcp__law-keyword__*`、`mcp__case-semantic__*` 等（格式 `mcp__<服务名>__<工具名>`）'

/** 每个服务器的启动预算（毫秒）；超时只让该服务缺席，不阻塞其它服务。 */
export const STARTUP_TIMEOUT_MS = 30_000

/** 允许的语言设置。`auto` 跟随 DSH 界面语言。 */
const LOCALES = ['auto', 'zh', 'en']

/** 通用接入指南里 9 个 Server 的原始配置键，用来和小写服务名互为别名。 */
export const GUIDE_ALIASES = {
  'pkulaw-law-search': 'law-semantic',
  'pkulaw-law-keyword': 'law-keyword',
  'pkulaw-case-semantic-search': 'case-semantic',
  'pkulaw-case-keyword': 'case-keyword',
  'pkulaw-law-item-keyword': 'law-article',
  'pkulaw-law-recognition': 'law-recognition',
  'pkulaw-case-number-recognition': 'case-number',
  'pkulaw-citation-validator': 'citation-check',
  'pkulaw-doc-link': 'doc-link',
  'pkulaw-law': 'law-keyword',
  'pkulaw-case': 'case-keyword',
  'pkulaw-fatiao': 'law-article',
  'law_recognition': 'law-recognition',
  'case_number_recognition': 'case-number',
  'pku_citation_validator': 'citation-check',
  'add-doc-link': 'doc-link',
}

/**
 * 一条服务覆盖项的配置 schema。
 *
 * `url` 留空表示沿用内置地址。覆盖项也接受 mcp.json 里的原始键
 * （如 `pkulaw-law-search`），插件会把它映射到相应服务。
 */
const ServerOverride = z.object({
  enabled: z.boolean().default(true),
  url: z.string().default(''),
})

export const Config = z.object({
  /** 总开关。关闭后所有法宝工具消失，凭据引用与覆盖项保留。 */
  enabled: z.boolean().default(true),
  /**
   * 保存 Access Token 的凭据引用名。服务器配置里只会出现
   * `${credential:<ref>}` 模板，真实值由凭据服务在每次连接时解析。
   */
  credentialRef: z.string().default(DEFAULT_CREDENTIAL_REF),
  /** 按服务 id（或通用配置里的原始键）覆盖内置目录：关闭单个服务，或改它的网关地址。 */
  servers: z.dict(ServerOverride).default({}),
  /**
   * 是否在系统提示词里写法宝接入状态与检索约定。开启时才写入：接入状态
   * （未接入/连接中/已接入，以及此刻不可用的服务）、成本约定（先关键词、
   * 语义检索更贵、余额查询不扣费）、条号与施行日期、可信级别与空结果语义、
   * 引用必须附法宝链接，以及「未接入或取不到时不得编造条文、案号、判决内容
   * 与链接」。关掉后模型仍可调用工具，但上述约束全部消失——除非你清楚不需要，
   * 否则保持开启。
   *
   * 这项只影响系统提示词；设置页的 Token 表单不受它影响，始终可用。
   */
  promptGuidance: z.boolean().default(true),
  /** 状态提示词使用的语言。 */
  language: z.union(LOCALES).default('auto'),
  /** 单个工具调用的超时（毫秒）。法宝语义检索常超过一分钟。 */
  toolCallTimeoutMs: z.number().step(1).min(1).default(90_000),
})

/**
 * 把配置里出现的服务键归一化成内置服务 id。
 * @param key - 内置 id，或 mcp.json 里的原始配置键。
 * @returns 内置服务 id；无法识别时返回归一化后的原键。
 */
export function canonicalServerId(key) {
  const trimmed = String(key).trim()
  if (GUIDE_ALIASES[trimmed] !== undefined) return GUIDE_ALIASES[trimmed]
  const lowered = trimmed.toLowerCase()
  return GUIDE_ALIASES[lowered] ?? lowered
}

/**
 * 把覆盖项整理成「内置 id → 覆盖」的映射，并报告无法识别的键。
 *
 * 无法识别的键如果给了 `url`，说明用户接的是插件目录之外的服务；这种
 * 键会原样保留并由 {@link buildServerPlan} 作为额外服务登记。
 * @param overrides - 用户配置里的 servers。
 * @param catalogIds - 内置目录里的 id 集合。
 * @returns 归一化后的覆盖映射与未识别的原始键。
 */
export function normalizeOverrides(overrides, catalogIds) {
  /** @type {Record<string, {enabled: boolean, url: string}>} */
  const normalized = {}
  const unknownKeys = []
  for (const [key, value] of Object.entries(overrides ?? {})) {
    const id = canonicalServerId(key)
    const entry = { enabled: value?.enabled !== false, url: typeof value?.url === 'string' ? value.url.trim() : '' }
    if (catalogIds.has(id)) {
      normalized[id] = entry
      continue
    }
    // 未识别的键：只有给了地址才当作自定义服务，否则记下来提示用户。
    if (entry.url === '') unknownKeys.push(key)
    else normalized[id] = entry
  }
  return { normalized, unknownKeys }
}

/**
 * 归一化服务名，使其满足 mcp-client 的 `[A-Za-z0-9_-]{1,32}`。
 * @param id - 服务 id。
 * @returns 合法服务名。
 */
export function serverNameOf(id) {
  const cleaned = String(id).replace(/[^A-Za-z0-9_-]/g, '-')
  return (cleaned || 'pkulaw').slice(0, 32)
}

/**
 * 是否已经带 `Bearer ` 前缀。
 * @param token - 解析出的值。
 * @returns 需要补前缀时返回 false。
 */
export function hasBearer(token) {
  return /^Bearer\s+/i.test(token)
}

/**
 * 造一个只含凭据模板的 Authorization 头。
 *
 * 这里刻意不解析 Token：mcp-client 会按 `expandTemplates` 在每次连接时
 * 解析模板，并把解析出的值登记为秘密用于脱敏。插件自己解析并拼字符串，
 * 等于把明文 Token 写进插件配置，既会被配置管理界面读到，也不会被脱敏。
 * @param credentialRef - 凭据引用名。
 * @returns 形如 `${credential:PKULAW_MCP_TOKEN}` 的模板。
 */
export function templateHeader(credentialRef) {
  return { Authorization: `\${credential:${credentialRef}}` }
}

/**
 * 造 mcp-client 的服务器配置。
 * @param server - 规划好的服务条目。
 * @param options - 凭据引用与调用预算。
 * @returns 传给 `ctx.mcpManager.register()` 的条目。
 */
export function registrationOf(server, options) {
  return {
    transport: 'streamable-http',
    url: server.url,
    headers: templateHeader(options.credentialRef),
    toolCallTimeoutMs: options.toolCallTimeoutMs,
    startupTimeoutMs: STARTUP_TIMEOUT_MS,
    // 模板里的值要在请求头里展开，并把展开结果从诊断里抹掉。
    expandTemplates: true,
  }
}

/**
 * 逐条把状态翻译成一句能用的话。
 *
 * 提示词里这段文字会直接给模型看，所以每一条都要能落到「对应用户做什么」，
 * 而不是只报一个内部状态名。
 * @param status - `ctx.mcpManager.list()` 返回的状态。
 * @returns 中文描述；无法判断时返回空串。
 */
export function describeStatus(status) {
  switch (status?.state) {
    case 'connected':
      return `已连接，${status.toolCount} 个工具`
    case 'connecting':
      return '正在连接'
    case 'reconnecting':
      return `连接中断，第 ${status.attempt}/${status.maxAttempts} 次重试`
    case 'waiting-credentials':
      return '等待凭据'
    case 'disabled':
      return '已被关闭'
    case 'closed':
      return '连接已关闭'
    case 'failed':
      return `连接失败（${status.reason}）`
    default:
      return ''
  }
}

/**
 * 把不可用服务整理成提示词里的一行。
 *
 * 只列服务名没有用：模型需要知道对应哪些工具不可用，用户需要知道是哪个产品。
 * @param offline - 记录好的不可用服务。
 * @param titleOf - 服务名 → 人读的产品名。
 * @param locale - `zh` 或 `en`。
 * @returns 一行说明。
 */
function offlineLine(offline, titleOf, locale) {
  const items = offline.map((entry) => {
    const title = titleOf(entry.name)
    return locale === 'zh'
      ? `${title}（${entry.name}，${entry.described}）`
      : `${title} (${entry.name}, ${entry.described})`
  })
  return locale === 'zh'
    ? `此刻不可用的服务：${items.join('、')}。它们对应的工具此刻不存在或会失败，不要假设可用。`
    : `Unavailable right now: ${items.join('; ')}. Their tools do not exist or fail right now — do not assume they work.`
}

/**
 * 生成系统提示词。
 *
 * 两种状态都写成事实而不是命令：已接入时说明依赖与服务边界，未接入时说明
 * 缺什么、去哪里补。提示词只描述当前真实状态，不承诺任何未验证的能力。
 * @param state - 当前接入状态。
 * @param language - 语言设置。
 * @returns 提示词文本；无需提示时返回空串。
 */
export function renderGuidance(state, language) {
  const zh = language === 'zh' || (language === 'auto' && String(state.locale).toLowerCase().startsWith('zh'))
  if (zh) return renderGuidanceZh(state)
  return renderGuidanceEn(state)
}

/**
 * 中文版状态提示词。
 * @param {any} state - 当前接入状态。
 * @returns {string} 提示词文本。
 */
function renderGuidanceZh(state) {
  const lines = ['## 北大法宝（PKULaw）法律数据']
  /** 服务名 → 产品名，离线列表里用人能看懂的称呼。 */
  const titleOf = (name) => PKULAW_SERVERS.find((server) => serverNameOf(server.id) === name)?.title ?? name
  if (state.mode === 'ready') {
    lines.push(
      `法宝 MCP 已接入。涉及法律法规、司法案例、检察文书、行政执法文书、法规沿革与引注核查的问题，应调用法宝工具取真实数据，不要凭记忆写条文、案号或判决内容。工具名形如 ${TOOL_PATTERN}。`,
      '条号规则：条文编号一律按今天的编号写（法宝里的「第十七条之一」写作 17.1）；但条文原文必须取该时点适用的版本，判断依据是施行日期，不是公布日期。',
      '成本约定：每次调用都扣积分，语义检索（`mcp__law-semantic__*`、`mcp__case-semantic__*`）比关键词检索（`mcp__law-keyword__*`、`mcp__case-keyword__*`）贵，先关键词、表达不出案情相似性再升级；不确定余额时先调 `mcp__account__get_points_balance`。不要为了「多查一点」把所有服务都调一遍。',
      '引用约定：引用法规、案例必须使用工具返回的法宝链接。结果标注可信级别时，B 级或标注存疑的不得直接作为结论，应说明需要复核，并尽量用 `mcp__law-article__*`、`mcp__citation-check__*` 核对原文；没有标注也不要当作高可信。',
      '空结果语义：沿革为空、关联材料为空只表示法宝未收录，不能写成「没有修订过」或「法律上没有这类关系」，也不能把空结果变成否定性法律结论。',
      '工具失败时如实说明失败原因与已经取到的结果，不要虚构返回内容；取不到时，结论必须标明未经法宝核验。',
    )
    if (state.offline.length > 0) lines.push(offlineLine(state.offline, titleOf, 'zh'))
    if (state.configuredElsewhere?.length > 0) {
      lines.push(`以下服务已由「设置 → MCP」自行配置，不由本插件提供：${state.configuredElsewhere.join('、')}。`)
    }
    return lines.join('\n')
  }
  if (state.mode === 'connecting') {
    lines.push(
      `法宝 MCP 尚未连上（正在连接或重连，凭据引用 \`${state.credentialRef}\`）。用户此刻问到法律数据时，可以尝试调用法宝工具（形如 ${TOOL_PATTERN}）；工具不存在或调用报错就如实说明「法宝服务尚未连上」，不要改用记忆作答，同时说明也可能是 Token 无效或已过期，并给出 https://mcp.pkulaw.com/console/apps 让用户核对。`,
    )
    if (state.offline.length > 0) lines.push(offlineLine(state.offline, titleOf, 'zh'))
    return lines.join('\n')
  }
  if (state.configuredElsewhere?.length > 0) {
    lines.push(
      `法宝 MCP 未由本插件接入：以下服务已配置在「设置 → MCP」里，工具是否存在、能否调用取决于那份配置：${state.configuredElsewhere.join('、')}。`,
      '调用前先确认工具确实存在；不存在或报错就如实说明未接入，不要编造法条原文、案号、判决内容或法宝链接。',
    )
    return lines.join('\n')
  }
  if (state.mode === 'waiting') {
    lines.push(
      `法宝 MCP 还没有可用服务：凭据引用 \`${state.credentialRef}\` 里还没有 Access Token，所以每个服务都在等凭据。`,
      '用户问到需要权威法律数据的问题时，说明当前未接入法宝，并引导：到 https://mcp.pkulaw.com/console/apps 创建应用，在「获取 Token」页生成 Access Token，再存到该凭据引用——存进 DSH 凭据存储后无需重启即会自动连接，只写同名环境变量则需要重启 DSH 才生效。',
      '在接入之前，不要编造法条原文、案号、判决内容或法宝链接；可以给出检索思路，但必须标明结论未经法宝核验。',
    )
    return lines.join('\n')
  }
  lines.push(
    `法宝 MCP 当前没有可用服务：已登记的 ${state.total ?? '全部'} 个服务都没有连接成功，凭据引用 \`${state.credentialRef}\` 是否可用、网关是否可达都需要核对。`,
    '此时不要编造法条原文、案号、判决内容或法宝链接；可以给出检索思路，但必须标明结论未经法宝核验。用户需要接入时，到 https://mcp.pkulaw.com/console/apps 检查应用与 Token，并确认网关 https://apim-gateway.pkulaw.com 可访问。',
  )
  if (state.offline.length > 0) lines.push(offlineLine(state.offline, titleOf, 'zh'))
  return lines.join('\n')
}

/**
 * 英文版状态提示词。
 * @param {any} state - 当前接入状态。
 * @returns {string} 提示词文本。
 */
function renderGuidanceEn(state) {
  const lines = ['## PKULaw legal data']
  /** Server name → product name, so the unavailable list reads like a product, not a slug. */
  const titleOf = (name) => PKULaw_SERVERS.find((server) => serverNameOf(server.id) === name)?.titleEn ?? name
  if (state.mode === 'ready') {
    lines.push(
      `PKULaw MCP is connected. For statutes, judicial cases, procuratorate documents, enforcement decisions, statute history, and citation checks, call the PKULaw tools (named \`mcp__<server>__<tool>\`, e.g. \`mcp__law-keyword__*\` or \`mcp__case-semantic__*\`) instead of answering from memory.`,
      'Article numbering: always number articles as they are numbered today (PKULaw’s “第十七条之一” and “17a” both become 17.1), but quote the text of the version in force at the date in question — decide that by the effective date, not the publication date.',
      'Cost: every call spends credits, and semantic search (\`mcp__law-semantic__*\`, \`mcp__case-semantic__*\`) costs more than keyword search (\`mcp__law-keyword__*\`, \`mcp__case-keyword__*\`). Start with keywords and escalate only when keywords cannot express the issue; when the remaining balance matters, call \`mcp__account__get_points_balance\`. Do not call every service just in case.',
      'Citations: always cite the PKULaw link the tool returned. When a result carries a credibility level, level B or anything flagged as uncertain must not be presented as a conclusion: say it needs re-checking and verify the text with \`mcp__law-article__*\` or \`mcp__citation-check__*\` where possible; a result with no level is not automatically reliable.',
      'Empty results: an empty history or related-material result means PKULaw has no record — not that nothing changed, and not that no such legal relationship exists. Never turn an empty result into a negative legal conclusion.',
      'When a tool fails, report the failure and what was already retrieved; never invent results. If nothing could be retrieved, mark the conclusion as not verified against PKULaw.',
    )
    if (state.offline.length > 0) lines.push(offlineLine(state.offline, titleOf, 'en'))
    if (state.configuredElsewhere?.length > 0) {
      lines.push(`Configured separately under Settings → MCP, not by this plugin: ${state.configuredElsewhere.join(', ')}.`)
    }
    return lines.join('\n')
  }
  if (state.mode === 'connecting') {
    lines.push(
      `PKULaw MCP is not connected yet (connecting or reconnecting; credential reference \`${state.credentialRef}\`). If the user needs legal data now, you may attempt a PKULaw tool (\`mcp__<server>__<tool>\`, e.g. \`mcp__law-keyword__*\`); if no such tool exists or the call fails, say the PKULaw service is not connected instead of answering from memory, mention that the access token may be invalid or expired, and point the user to https://mcp.pkulaw.com/console/apps.`,
    )
    if (state.offline.length > 0) lines.push(offlineLine(state.offline, titleOf, 'en'))
    return lines.join('\n')
  }
  if (state.configuredElsewhere?.length > 0) {
    lines.push(
      `PKULaw is not connected by this plugin: these services are configured under Settings → MCP instead, so whether their tools exist and work depends on that configuration: ${state.configuredElsewhere.join(', ')}.`,
      'Check that the tool really exists before calling it; if it does not exist or fails, say PKULaw is not connected rather than inventing statute text, case numbers, holdings, or PKULaw links.',
    )
    return lines.join('\n')
  }
  if (state.mode === 'waiting') {
    lines.push(
      `PKULaw MCP has no usable service yet: credential reference \`${state.credentialRef}\` holds no access token, so every service is waiting for credentials.`,
      'For a legal question that needs authoritative data, say PKULaw is not connected and point the user to https://mcp.pkulaw.com/console/apps to create an application, generate an access token, and store it under that reference — storing it in the DSH credential store connects without a restart, while only writing the environment variable of the same name takes effect after DSH restarts.',
      'Until then, do not fabricate statute text, case numbers, holdings, or PKULaw links; mark any unverified conclusion as unverified.',
    )
    return lines.join('\n')
  }
  lines.push(
    `PKULaw MCP has no usable service right now: none of the registered services connected, so both the credential reference \`${state.credentialRef}\` and the gateway https://apim-gateway.pkulaw.com need checking.`,
    'Do not fabricate statute text, case numbers, holdings, or PKULaw links; mark any unverified conclusion as unverified. To reconnect, check the application and token at https://mcp.pkulaw.com/console/apps and confirm the gateway is reachable.',
  )
  if (state.offline.length > 0) lines.push(offlineLine(state.offline, titleOf, 'en'))
  return lines.join('\n')
}

/**
 * 某个服务名是不是被「设置 → MCP」里的手配条目占用了。
 *
 * `mcpManager.register()` 在同一名字已配置时会直接抛错，而手配是合法的那种
 * 「占位」：用户自己写好了 mcp.json 就不需要插件再登记一遍。这里只判断占用
 * 来源，好把日志与提示词写成「已由 MCP 设置提供」而不是笼统的注册失败。
 * @param {any} ctx - 插件上下文。
 * @param {string} name - 服务名。
 * @returns {boolean} 已配置时返回 `true`。
 */
export function isConfiguredCollision(ctx, name) {
  try {
    const entry = ctx.mcpManager.list().find((server) => server.name === name)
    return entry?.configured === true
  } catch {
    return false
  }
}

/**
 * `@Remote` 的运行时等价物。
 *
 * DSH 的 Typert 网关只从两类东西里认 Remote 方法：生成产物里的严格描述符，
 * 或 Service 类原型上的 marker 描述符。后者由 `@Remote` 装饰器写入，而本包
 * 是纯 JS，没有转译，用不了装饰器语法，所以这里直接写同一个描述符。
 *
 * 描述符是稳定的接口（`readRemoteMethodDescriptor()` 校验 `version === 1`），
 * 但它在协议包内部，没有导出。写不进去时**不必**让整个插件挂掉：Token 表单
 * 用不了，但 MCP 服务照常登记，所以失败只记日志。
 *
 * @param {any} type - 服务的类。
 * @param {string} method - 方法名。
 * @returns {boolean} 标记成功时为 `true`。
 */
function markRemoteMethod(type, method) {
  const key = '@deepseek-ai/dsh-typert-protocol/remote-methods'
  try {
    const prototype = type.prototype
    const existing = Object.getOwnPropertyDescriptor(prototype, key)?.value
    const methods = Array.isArray(existing?.methods) ? existing.methods : []
    if (methods.some((candidate) => candidate?.method === method)) return true
    Object.defineProperty(prototype, key, {
      configurable: true,
      value: Object.freeze({
        version: 1,
        methods: Object.freeze([...methods, Object.freeze({ method, invocation: Object.freeze({ kind: 'direct' }) })]),
      }),
    })
    return true
  } catch {
    return false
  }
}

/**
 * 设置页 Token 表单的 Host 侧。
 *
 * 三个方法对浏览器半侧就是 `ctx.remote.pkulawTerminal.status()` 之类；返回
 * 值必须是纯 JSON（网关按边界校验），所以这里只回结论，不回 Token。
 *
 * 为什么不继承 `Service`、也不写 `@Remote` 装饰器：DSH 只路由模块解析，不转译
 * 插件源码，本包发布的是普通 `.js`，装饰器语法过不了解析器；而 `@deepseek-ai/cordis`
 * 里的 `Service` 不在本包的依赖里，为一个字段引它会让插件在别人的 profile 里装不上。
 * Cordis 接受「类即插件」（`new Class(ctx, config)`），服务挂载与 Remote 标记都自己写。
 */
export class PkulawTerminal {
  /**
   * @param {any} ctx - 插件上下文。
   * @param {{ ref?: string, config?: any }} [options] - `ctx.plugin()` 传进来的
   *   插件配置：`ref` 是凭据引用名，`config` 是主插件那份已校验配置（只用来
   *   重算服务清单）。
   */
  constructor(ctx, options = {}) {
    this.ctx = ctx
    this.ref = options?.ref ?? DEFAULT_CREDENTIAL_REF
    this.config = options?.config ?? { servers: undefined }
    /**
     * 网关靠这个绑定发现「这个服务有 Remote 方法」并拿到 wire 命名空间。
     * 形状与协议包 `bindTypertRemote()` 的返回值一致（`{ service, serviceKey, namespace }`），
     * 网关只读 `namespace`，所以不必为了这一个字符串引入运行时依赖。
     */
    this.typertRemote = Object.freeze({
      service: this,
      serviceKey: PKULAW_REMOTE_NAMESPACE,
      namespace: PKULAW_REMOTE_NAMESPACE,
    })
    /** 上一次显式探活的结论；页面上「保存后立刻验证」那一行就是它。 */
    this.check = undefined
  }

  /**
   * 把本实例登记成 Cordis 服务 `pkulawTerminal`。
   *
   * Cordis 的类插件只做 `new Class(ctx, config)`，既不会自动挂服务，也不会调
   * `start()` 之类的约定方法；它唯一会做的是
   * `new Class(...)` → 跑 `[Symbol.for('cordis.initHooks')]` → 调
   * `[Symbol.for('cordis.init')]?.()`。所以挂服务必须写成这个钩子，写成普通
   * 方法名永远不会被调用，浏览器半侧 `inject: ['remote.pkulawTerminal']`
   * 也就永远等不到命名空间。继承 `Service` 之所以「能用」，正是因为它的基类
   * 定义了同名钩子。
   * @returns {void}
   */
  [Symbol.for('cordis.init')]() {
    this.ctx.provide(PKULAW_REMOTE_NAMESPACE, this, true)
  }

  /** 状态里出现的服务集合，用来挑出本插件登记的那些。 */
  serversOf() {
    const config = this.config
    const catalogIds = new Set(PKULAW_SERVERS.map((server) => server.id))
    const { normalized } = normalizeOverrides(config.servers, catalogIds)
    return buildServerPlan(PKULAW_SERVERS, normalized, serverNameOf).servers
  }

  /**
   * 读一次凭据与服务器状态。
   *
   * 只读：不改配置、不写凭据，页面刷新时随便调。
   * @returns {Promise<Record<string, any>>} 状态视图。
   */
  async status() {
    const check = this.check ?? null
    const ref = credentialRefOf(this.ref)
    let info
    try {
      info = await this.ctx.credentials.describe(ref)
    } catch (error) {
      return { ok: false, code: 'credentials-unavailable', message: errorText(error) }
    }
    const servers = this.serversOf().map((server) => {
      let entry
      try {
        entry = this.ctx.mcpManager.list().find((candidate) => candidate.name === server.serverName)
      } catch {
        entry = undefined
      }
      return {
        id: server.id,
        name: server.serverName,
        title: server.title,
        titleEn: server.titleEn,
        state: entry?.status?.state ?? 'unregistered',
        detail: describeStatus(entry?.status),
        toolCount: entry?.status?.state === 'connected' ? entry.status.toolCount : 0,
      }
    })
    const connected = servers.filter((server) => server.state === 'connected').length
    const waiting = servers.filter((server) => server.state === 'waiting-credentials').length
    return {
      ok: true,
      credentialRef: this.ref,
      consoleUrl: TOKEN_CONSOLE_URL,
      token: {
        configured: info.configured === true,
        // 解析层的来源：`store` 是 DSH 凭据存储（改完即时生效），环境变量则要重启。
        source: info.source ?? null,
        writable: info.writable === true,
        masked: info.masked ?? null,
      },
      servers: { total: servers.length, connected, waiting, items: servers },
      check,
    }
  }

  /**
   * 保存 Token 并立刻探活。
   *
   * 先写凭据：写入会触发 `credentials/reference-updated`，等凭据的服务自己
   * 重连；随后用 `probe` 单独验一次真伪，好让页面当场看到「Token 有效 /
   * 无效」，而不是等模型下一次调用才发现。探活失败不回滚写入——用户可能
   * 只是暂时断网，删掉他刚输入的 Token 反而更糟。
   * @param {string} token - 用户粘贴的 Access Token；可带 `Bearer ` 前缀。
   * @returns {Promise<Record<string, any>>} 保存后的状态视图。
   */
  async saveToken(token) {
    const text = typeof token === 'string' ? token.trim() : ''
    if (text === '') return { ok: false, code: 'empty', message: 'The access token is empty.' }
    if (!/^[\x20-\x7E]+$/.test(text)) {
      return { ok: false, code: 'invalid', message: 'The access token contains characters outside printable ASCII — check for a stray space or a wrapped paste.' }
    }
    try {
      await this.ctx.credentials.set(credentialRefOf(this.ref), hasBearer(text) ? text.replace(/^Bearer\s+/i, '') : text)
    } catch (error) {
      return { ok: false, code: 'write-failed', message: errorText(error) }
    }
    this.check = await probeOnce(this.ctx, this.serversOf()[0]?.serverName)
    return this.status()
  }

  /**
   * 删除已保存的 Token。
   *
   * 只删 DSH 凭据存储里的值；同名环境变量（如果有）会重新生效，所以页面
   * 据此重新读一次状态，而不是直接显示「未配置」。
   * @returns {Promise<Record<string, any>>} 删除后的状态视图。
   */
  async clearToken() {
    try {
      await this.ctx.credentials.unset(credentialRefOf(this.ref))
    } catch (error) {
      return { ok: false, code: 'write-failed', message: errorText(error) }
    }
    this.check = undefined
    return this.status()
  }
}

/** 三个端点对浏览器半侧开放。 */
const PKULAW_REMOTE_MARKED = ['status', 'saveToken', 'clearToken']
  .every((method) => markRemoteMethod(PkulawTerminal, method))

/**
 * 造一个凭据引用。
 *
 * 凭据服务接受的是带 brand 的字符串，运行时就是字符串本身；这里不依赖
 * `@deepseek-ai/dsh-credentials` 的导出，插件才能在缺少该包的 profile 里
 * 照常加载（只是保存 Token 会失败并如实报错）。
 * @param {string} name - 凭据引用名。
 * @returns {any} 引用值。
 */
function credentialRefOf(name) {
  return name
}

/**
 * 对第一个可用服务探活一次。
 * @param {any} ctx - 插件上下文。
 * @param {string} [name] - 服务名。
 * @returns {Promise<any>} 探活结论；没有服务或探活抛错时返回失败结论。
 */
async function probeOnce(ctx, name) {
  if (name === undefined) return { ok: false, stage: 'config', message: 'No PKULaw server is registered.' }
  try {
    const result = await ctx.mcpManager.probe(name, { timeoutMs: PROBE_TIMEOUT_MS, maxPages: 1, maxToolNames: 50 })
    if (result.ok === true) {
      return { ok: true, server: name, toolCount: result.toolNames.length, durationMs: result.durationMs }
    }
    return { ok: false, server: name, stage: result.stage, message: result.message, durationMs: result.durationMs }
  } catch (error) {
    return { ok: false, server: name, stage: 'probe', message: errorText(error) }
  }
}

/**
 * 把任意错误整理成一句话。
 * @param {unknown} error - 抛出的值。
 * @returns {string} 说明文本。
 */
function errorText(error) {
  if (error instanceof Error) return error.message
  return String(error)
}

/**
 * 插件入口。
 * @param {any} ctx - Cordis 上下文，已注入 `mcpManager`。
 * @param {any} config - 已校验配置。
 */
export function apply(ctx, config) {
  if (!config.enabled) {
    ctx.logger.info('[dsh-pkulaw] disabled by configuration; no PKULaw servers registered')
    return
  }

  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(config.credentialRef)) {
    throw new Error(
      `credentialRef "${config.credentialRef}" is not a usable credential reference — use letters, digits, and underscores, e.g. PKULAW_MCP_TOKEN`,
    )
  }

  // 浏览器半侧（设置页的 Token 表单）通过 Remote 端点
  // `pkulawTerminal/<方法>` 调这三个方法；Host 侧就是把 PkulawTerminal
  // 作为 Cordis 服务注册进去，原型上的 marker 由 Typert 网关发现并派发。
  // 注册放在 apply 最前面：即使没有任何服务登记成功，设置页仍然要能读到状态、
  // 保存 Token——那正是用户来修问题的时候。
  // 注意 `ctx.plugin()` 期望的签名是 `(plugin, config, name)`，第二个参数会作为
  // 插件配置传给构造函数，所以凭据引用名与配置一起打包成一个对象传进去。
  if (PKULAW_REMOTE_MARKED) {
    ctx.plugin(PkulawTerminal, { ref: config.credentialRef, config })
  } else {
    ctx.logger.warn('[dsh-pkulaw] could not mark the Remote methods; the settings Token form is unavailable')
  }

  const catalogIds = new Set(PKULAW_SERVERS.map((server) => server.id))
  const { normalized, unknownKeys } = normalizeOverrides(config.servers, catalogIds)
  for (const key of unknownKeys) {
    ctx.logger.warn(`[dsh-pkulaw] servers.${key} is not a built-in service and has no url; ignored`)
  }

  const plan = buildServerPlan(PKULAW_SERVERS, normalized, serverNameOf)
  for (const diagnostic of planDiagnostics(plan, unknownKeys)) ctx.logger.warn(`[dsh-pkulaw] ${diagnostic}`)

  /** 当前状态；系统提示词与日志都按它渲染。 */
  const state = {
    credentialRef: config.credentialRef,
    locale: currentLocale(ctx),
    /**
     * `waiting`（还在等凭据）| `connecting`（正在连/重连）| `ready`（至少一个连上）
     * | `down`（连不上，原因待查）。第一次刷新前用 `waiting`：注册刚完成时最多
     * 的状态就是「等凭据」，不预先断言已经接入。
     */
    mode: 'waiting',
    offline: [],
    /** 已登记的服务数，用于「全部连接失败」的说明。 */
    total: plan.servers.length,
    /** 已在「设置 → MCP」里手配了同名服务的服务名；本插件不再重复登记。 */
    configuredElsewhere: [],
  }

  if (config.promptGuidance) {
    ctx.effect(
      () =>
        ctx.systemPrompt.section({
          name: PROMPT_SECTION,
          order: 620,
          interpolate: false,
          text: () => renderGuidance(state, config.language),
        }),
      'dsh-pkulaw.guidance',
    )
  }

  /** 已登记的服务器：id → 注销函数。 */
  const registrations = new Map()

  /**
   * 登记一个法宝服务。
   * @param {any} server - 规划好的服务条目。
   * @param {string} id - 注册用的服务 id（可能是自定义键）。
   * @returns {boolean} 登记成功时为 `true`。
   */
  function register(server, id) {
    try {
      const disposer = ctx.mcpManager.register(server.serverName, registrationOf(server, config))
      registrations.set(id, disposer)
      return true
    } catch (error) {
      ctx.logger.warn(`[dsh-pkulaw] registering ${id} failed: ${error?.message ?? error}`)
      return false
    }
  }

  /** 本插件的服务名集合，用来从管理器返回的全部服务器里挑出自己那几个。 */
  const registeredNames = new Set()
  for (const server of plan.servers) {
    if (register(server, server.id)) registeredNames.add(server.serverName)
    else if (isConfiguredCollision(ctx, server.serverName)) state.configuredElsewhere.push(server.serverName)
  }

  if (registrations.size === 0) {
    state.mode = 'unconfigured'
    if (state.configuredElsewhere.length > 0) {
      // 用户把这些服务手配进了「设置 → MCP」：工具照样可用，插件就不再重复登记，
      // 也不该再把状态说成「未接入」。
      ctx.logger.info(
        `[dsh-pkulaw] ${state.configuredElsewhere.length} service(s) are already configured in MCP settings; `
        + 'the plugin leaves them to that configuration',
      )
      return
    }
    ctx.logger.warn('[dsh-pkulaw] no PKULaw server was registered; check the servers overrides')
    return
  }

  /** 每个服务器当前状态，用于提示词只列出真正不可用的服务。 */
  const statuses = new Map()

  /**
   * 读取一次实时状态。用 `list()` 而不是自己维护连接：连接、重连、凭据等待
   * 全部由 mcp-client 维护，插件只做投影。
   */
  function refreshStatus() {
    let servers
    try {
      servers = ctx.mcpManager.list()
    } catch (error) {
      ctx.logger.warn(`[dsh-pkulaw] reading MCP status failed: ${error?.message ?? error}`)
      return
    }
    statuses.clear()
    state.offline = []
    let connected = 0
    let waiting = 0
    let pending = 0
    let seen = 0
    for (const entry of servers) {
      if (!registeredNames.has(entry.name)) continue
      seen += 1
      statuses.set(entry.name, entry.status)
      const current = entry.status?.state
      if (current === 'connected') connected += 1
      else if (current === 'waiting-credentials') waiting += 1
      else pending += 1
      if (current === 'waiting-credentials' || current === 'failed') {
        state.offline.push({ name: entry.name, described: describeStatus(entry.status) })
      }
    }
    state.total = seen
    // 三态要分开：还在连/重连才是 `connecting`；全部卡在等凭据才是 `waiting`
    // （提示词据此说「凭据引用里还没有 Token」）；否则如实说没有可用服务，
    // 不要替用户下「Token 没有」的结论。
    if (connected > 0) state.mode = 'ready'
    else if (waiting > 0 && pending === 0) state.mode = 'waiting'
    else if (pending > 0) state.mode = 'connecting'
    else state.mode = 'down'
  }

  // 第一次刷新：注册是同步完成的，但服务器状态要等管理器开始挂载才有内容；
  // 放到微任务里读，既不在 `apply` 里阻塞网络，也避免读到空表就下结论。
  void Promise.resolve().then(refreshStatus)

  ctx.effect(
    () =>
      ctx.on('mcp-manager/status', (serverName, status) => {
        if (!registeredNames.has(serverName)) return
        statuses.set(serverName, status)
        refreshStatus()
      }),
    'dsh-pkulaw.status',
  )

  ctx.effect(
    () => () => {
      for (const disposer of registrations.values()) {
        try {
          disposer()
        } catch (error) {
          ctx.logger.warn(`[dsh-pkulaw] unregistering a server failed: ${error?.message ?? error}`)
        }
      }
      registrations.clear()
      statuses.clear()
    },
    'dsh-pkulaw.registrations',
  )

  ctx.logger.info(
    `[dsh-pkulaw] registered ${registrations.size} PKULaw server(s); access token from credential "${config.credentialRef}"`,
  )
}

/**
 * 当前界面语言，用于 `language: auto`。
 * @param {any} ctx - 插件上下文。
 * @returns {string} BCP 47 语言标签；未知时用 zh。
 */
function currentLocale(ctx) {
  const locale = ctx.get('locale')
  const value = typeof locale?.current === 'string' ? locale.current : locale?.current?.id
  return typeof value === 'string' && value !== '' ? value : 'zh'
}

/** 导出目录，供文档与测试引用。 */
export { PKULAW_SERVERS }
