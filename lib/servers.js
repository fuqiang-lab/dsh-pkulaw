/**
 * 北大法宝 MCP 通用接入模式的内置服务目录。
 *
 * 目录来源（2026-11 核对）：
 * - 官方接入指南 `https://mcp.pkulaw.com/docs?doc=mcp-integration` 第一屏给出的
 *   「MCP 通用配置 · 9 个 Server」`mcp.json`；
 * - 官方 `@pkulaw/mcp-cli` 包内的 `dist/config/servers.json` 与 README「内置路由」
 *   表，用来补全同一网关下新增的沿革、检察文书、行政执法、积分、反馈等服务。
 *
 * 13 个业务服务的每个 `url` 都做过实测：未带凭据时网关返回
 * `401 {"code":"900902","message":"Missing Credentials"}`，说明路径存在且接受
 * `Authorization: Bearer` 鉴权。
 *
 * 客户端写法有两处差异，这里统一：官方 mcp.json 里的 url 不带 `/mcp` 后缀
 * （网关按客户端类型补），而 MCP 协议端点就是同路径下的 `/mcp`；`pkulaw-account`
 * 只出现在 CLI 目录里，没有公开文档页。`servers.<id>.url` 可以单点改写，因此
 * 切换测试网关不必改代码。
 */

/**
 * 一个内置法宝服务。
 * @typedef {object} PkulawServer
 * @property {string} id 稳定服务 id，也是模型可见的工具名空间（`mcp__<id>__<tool>`）。
 * @property {string} title 中文服务名。
 * @property {string} titleEn 英文服务名。
 * @property {string} description 中文用途说明。
 * @property {string} descriptionEn 英文用途说明。
 * @property {string} path 网关路径。
 * @property {string[]} tools 该服务对外提供的工具名，用于文档与排查。
 * @property {string} [docUrl] 官方文档页。
 */

/** 网关根地址。 */
export const GATEWAY_BASE_URL = 'https://apim-gateway.pkulaw.com'

/** @type {PkulawServer[]} */
export const PKULAW_SERVERS = [
  {
    id: 'law-keyword',
    title: '检索法律法规-关键词',
    titleEn: 'Statutes by keyword',
    description: '按标题或正文关键词精确匹配法规，返回法规列表与法宝链接。',
    descriptionEn: 'Exact keyword match over statute titles and text; returns statutes with PKULaw links.',
    path: '/mcp-law/mcp',
    tools: ['search_laws_by_keyword', 'search_law_articles_by_keyword'],
    docUrl: 'https://mcp.pkulaw.com/docs?doc=df85f5c9-5bca-43d1-ad55-0a52017db1ae',
  },
  {
    id: 'law-semantic',
    title: '检索法律法规-语义',
    titleEn: 'Statutes by meaning',
    description: '用自然语言描述问题，按语义检索法规与法条。',
    descriptionEn: 'Describe the issue in natural language and retrieve statutes and articles by meaning.',
    path: '/mcp-law-search-service/mcp',
    tools: ['search_laws', 'search_law_articles'],
    docUrl: 'https://mcp.pkulaw.com/docs?doc=3836b0ee-676a-43bb-b2a0-89826017910a',
  },
  {
    id: 'law-article',
    title: '精准查找法条-关键词',
    titleEn: 'Article lookup',
    description: '按法规名称与条号取具体条文原文，可连续取一个条号区间。',
    descriptionEn: 'Fetch exact article text by statute title and article number, or an article range.',
    path: '/mcp-fatiao/mcp',
    tools: ['get_law_article', 'get_law_articles_by_range'],
    docUrl: 'https://mcp.pkulaw.com/docs?doc=8204b7ff-1a08-4f22-91dd-acb99ae58c04',
  },
  {
    id: 'case-semantic',
    title: '检索司法案例-语义',
    titleEn: 'Cases by meaning',
    description: '按案情自然语言描述检索类案与判决。',
    descriptionEn: 'Retrieve similar cases and judgments from a natural-language description of the facts.',
    path: '/mcp-case-search-service/mcp',
    tools: ['search_cases'],
    docUrl: 'https://mcp.pkulaw.com/docs?doc=6c681f58-4f11-4e0c-98ec-cd6252dfe486',
  },
  {
    id: 'case-keyword',
    title: '检索司法案例-关键词',
    titleEn: 'Cases by keyword',
    description: '按案例标题或正文关键词检索案例列表。',
    descriptionEn: 'Keyword search over case titles and text.',
    path: '/mcp-case/mcp',
    tools: ['search_cases_by_keyword'],
    docUrl: 'https://mcp.pkulaw.com/docs?doc=f61f0d5b-7c5f-4804-8318-72f3be2bd734',
  },
  {
    id: 'case-number',
    title: '案号识别与溯源',
    titleEn: 'Case number recognition',
    description: '从文本中识别并规范案号，溯源到法宝案例原文。',
    descriptionEn: 'Recognize and normalize case numbers in text and trace them to PKULaw case records.',
    path: '/case_number_recognition/mcp',
    tools: ['recognize_case_numbers'],
    docUrl: 'https://mcp.pkulaw.com/docs?doc=91c88a1c-84d0-4742-bcbf-73e55b307120',
  },
  {
    id: 'law-recognition',
    title: '法条识别与溯源',
    titleEn: 'Citation recognition',
    description: '从文本中识别法规名称与条款，对齐法宝标准库并返回法条全文与来源链接。',
    descriptionEn: 'Recognize statute and clause citations in text, align them to PKULaw, and return the text and source link.',
    path: '/law_recognition/mcp',
    tools: ['recognize_law_citations'],
    docUrl: 'https://mcp.pkulaw.com/docs?doc=72b861fe-47e3-4bfc-9bb7-9d948503dd08',
  },
  {
    id: 'citation-check',
    title: '修正生成幻觉-法条',
    titleEn: 'Citation validator',
    description: '核验问答里的法条与司法解释引用，返回权威条文与原文地址，用于纠正引注幻觉。',
    descriptionEn: 'Verify statute and interpretation citations in an answer and return authoritative text with source links.',
    path: '/pku_citation_validator/mcp',
    tools: ['verify_law_citations'],
    docUrl: 'https://mcp.pkulaw.com/docs?doc=74407400-ba0d-4bf9-8fe3-0290e9106c40',
  },
  {
    id: 'doc-link',
    title: '法宝超链',
    titleEn: 'PKULaw links',
    description: '为一段文本里的法规名称与条款自动加上指向法宝原文的超链接。',
    descriptionEn: 'Add PKULaw hyperlinks to statute names and clauses in a passage of text.',
    path: '/add-doc-link/mcp',
    tools: ['add_law_links'],
    docUrl: 'https://mcp.pkulaw.com/docs?doc=21568f2c-db18-4e92-b717-a086e97032e6',
  },
  {
    id: 'law-history',
    title: '法规与法条沿革',
    titleEn: 'Statute history',
    description: '查整部法的版本链、关联配套材料、某一条的历次文本，以及两个版本的逐字差异。',
    descriptionEn: 'Version chains, related materials, an article’s revision history, and version diffs.',
    path: '/pkulaw-statute-history/mcp',
    tools: ['list_law_versions', 'list_related_legal_materials', 'get_law_article_history', 'diff_law_article_versions'],
    docUrl: 'https://mcp.pkulaw.com/docs?doc=1a07e837-f3ec-4355-a166-578aca718e9c',
  },
  {
    id: 'procuratorate',
    title: '检索检察文书',
    titleEn: 'Procuratorate documents',
    description: '按案情、案号或标题检索起诉书、不起诉决定书等检察文书，返回题录与法宝链接。',
    descriptionEn: 'Search indictments, non-prosecution decisions, and other procuratorate documents by facts, number, or title.',
    path: '/pkulaw-procuratorate-doc/mcp',
    tools: ['search_procuratorate'],
    docUrl: 'https://mcp.pkulaw.com/docs?doc=3d731a91-b031-4345-b685-02fb3021010c',
  },
  {
    id: 'enforcement',
    title: '检索行政执法',
    titleEn: 'Enforcement decisions',
    description: '按发文案号、标题或违法事实检索行政处罚决定书、行政处理等公开文书。',
    descriptionEn: 'Search penalty decisions and enforcement documents by number, title, or violation facts.',
    path: '/pkulaw-enforcement-doc/mcp',
    tools: ['search_enforcement'],
    docUrl: 'https://mcp.pkulaw.com/docs?doc=8aa4077f-c3ee-4ab4-9a6b-7cff65d0a006',
  },
  {
    id: 'account',
    title: '积分与开通',
    titleEn: 'Credits and services',
    description: '查询当前 Token 的积分余额、即将过期积分，以及各服务的开通状态与单次扣分（0 积分）。',
    descriptionEn: 'Check the access token’s credit balance, expiring credits, and which services are enabled (costs no credits).',
    path: '/pkulaw-account/mcp',
    tools: ['get_points_balance', 'list_entitlements', 'get_points_usage'],
  },
  {
    id: 'feedback',
    title: '问题反馈',
    titleEn: 'Feedback',
    description: '在用户同意后把问题反馈提交给北大法宝。调用不扣积分。',
    descriptionEn: 'Submit user-approved feedback to PKULaw. Costs no credits.',
    path: '/pkulaw-feedback/mcp',
    tools: ['submit_feedback'],
  },
]

/**
 * 规划实际要登记的服务器。
 *
 * 覆盖规则：`servers.<id>.enabled === false` 关闭该服务；`servers.<id>.url`
 * 非空则替换网关地址。覆盖项里的键若不在内置目录中，只要给了 `url` 就作为
 * 额外服务登记 —— 法宝上线新服务时，用户不必等插件升级。
 *
 * @param {PkulawServer[]} catalog - 内置目录。
 * @param {Record<string, {enabled?: boolean, url?: string}>} overrides - 已归一化的覆盖项。
 * @param {(id: string) => string} nameOf - 服务名归一化函数。
 * @param {string} [gateway] - 网关根地址。
 * @returns {{servers: Array<{id: string, serverName: string, url: string, tools: string[]}>, unknown: string[], disabled: string[]}} 规划结果。
 */
export function buildServerPlan(catalog, overrides = {}, nameOf = (id) => id, gateway = GATEWAY_BASE_URL) {
  /** @type {Array<{id: string, serverName: string, url: string, tools: string[]}>} */
  const servers = []
  /** @type {string[]} */
  const disabled = []
  /** @type {string[]} */
  const unknown = []
  /** @type {Set<string>} */
  const names = new Set()
  const seen = new Set()

  /**
   * 记一个服务，同名服务只登记一次：serverName 在管理器里必须全局唯一。
   * @param {{id: string, serverName: string, url: string, tools: string[]}} server - 待登记服务。
   */
  function push(server) {
    if (names.has(server.serverName)) {
      unknown.push(server.id)
      return
    }
    names.add(server.serverName)
    servers.push(server)
  }

  for (const entry of catalog) {
    const override = overrides[entry.id]
    if (override?.enabled === false) {
      disabled.push(entry.id)
      continue
    }
    seen.add(entry.id)
    push({
      id: entry.id,
      serverName: nameOf(entry.id),
      url: typeof override?.url === 'string' && override.url !== '' ? override.url : gateway + entry.path,
      tools: entry.tools ?? [],
    })
  }

  for (const [id, override] of Object.entries(overrides)) {
    if (seen.has(id) || override?.enabled === false) continue
    const url = typeof override?.url === 'string' ? override.url : ''
    if (url === '') {
      unknown.push(id)
      continue
    }
    push({ id, serverName: nameOf(id), url, tools: [] })
  }

  return { servers, unknown, disabled }
}

/**
 * 把规划结果翻译成面向人的诊断文本。
 * @param {ReturnType<typeof buildServerPlan>} plan - 规划结果。
 * @param {string[]} [unknownKeys] - 配置里出现、但既不是内置服务也没给 url 的键。
 * @returns {string[]} 诊断行。
 */
export function planDiagnostics(plan, unknownKeys = []) {
  const lines = []
  const missing = plan.unknown.filter((id) => !unknownKeys.includes(id))
  if (missing.length > 0) {
    lines.push(`servers 里的 ${missing.join('、')} 已忽略（服务名冲突或缺少 url）。`)
  }
  if (plan.disabled.length > 0) {
    lines.push(`已按配置关闭：${plan.disabled.join('、')}。`)
  }
  if (plan.servers.length === 0) {
    lines.push('所有法宝服务都被 servers 覆盖项关闭了，不会注册任何工具。')
  }
  return lines
}