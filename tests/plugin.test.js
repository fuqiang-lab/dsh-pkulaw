import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { describe, it } from 'node:test'

import {
  GUIDE_ALIASES,
  PKULAW_HOST_METHODS,
  PKULAW_REMOTE_NAMESPACE,
  PKULAW_SERVERS,
  PkulawTerminal,
  canonicalServerId,
  normalizeOverrides,
  registrationOf,
  renderGuidance,
  serverNameOf,
  templateHeader,
} from '../index.js'
import { buildServerPlan, planDiagnostics } from '../lib/servers.js'

const catalogIds = new Set(PKULAW_SERVERS.map((server) => server.id))

describe('内置目录', () => {
  it('覆盖通用接入指南的 9 个 Server 与 CLI 的扩展服务', () => {
    assert.equal(PKULAW_SERVERS.length, 14)
    const ids = PKULAW_SERVERS.map((server) => server.id)
    assert.equal(new Set(ids).size, ids.length, '服务 id 必须唯一')
    for (const guideKey of [
      'pkulaw-law-search',
      'pkulaw-law-keyword',
      'pkulaw-case-semantic-search',
      'pkulaw-case-keyword',
      'pkulaw-law-item-keyword',
      'pkulaw-law-recognition',
      'pkulaw-case-number-recognition',
      'pkulaw-citation-validator',
      'pkulaw-doc-link',
    ]) {
      assert.ok(GUIDE_ALIASES[guideKey], `通用配置键 ${guideKey} 必须映射到内置服务`)
      assert.ok(catalogIds.has(GUIDE_ALIASES[guideKey]))
    }
  })

  it('每个服务都有网关路径、工具名与说明', () => {
    for (const server of PKULAW_SERVERS) {
      assert.match(server.path, /^\/[a-z_-]+\/mcp$/, `${server.id} 的路径`)
      assert.ok(server.tools.length > 0, `${server.id} 至少要有一个工具`)
      assert.ok(server.title && server.titleEn && server.description && server.descriptionEn, `${server.id} 的文案`)
    }
  })

  it('服务名满足 mcp-client 的命名约束', () => {
    const pattern = /^[A-Za-z0-9_-]{1,32}$/
    const names = PKULAW_SERVERS.map((server) => serverNameOf(server.id))
    for (const name of names) assert.match(name, pattern)
    assert.equal(new Set(names).size, names.length, '服务名必须唯一')
  })
})

describe('配置归一化', () => {
  it('原始配置键映射到内置服务 id', () => {
    assert.equal(canonicalServerId('pkulaw-law-search'), 'law-semantic')
    assert.equal(canonicalServerId('law_recognition'), 'law-recognition')
    assert.equal(canonicalServerId('law-keyword'), 'law-keyword')
    assert.equal(canonicalServerId('  Pkulaw-Doc-Link '), 'doc-link')
  })

  it('关闭单个服务，其它服务不受影响', () => {
    const { normalized, unknownKeys } = normalizeOverrides({ 'pkulaw-case-semantic-search': { enabled: false } }, catalogIds)
    assert.deepEqual(normalized, { 'case-semantic': { enabled: false, url: '' } })
    assert.deepEqual(unknownKeys, [])
    const plan = buildServerPlan(PKULAW_SERVERS, normalized, serverNameOf)
    assert.equal(plan.servers.length, PKULAW_SERVERS.length - 1)
    assert.ok(!plan.servers.some((server) => server.id === 'case-semantic'))
    assert.deepEqual(plan.disabled, ['case-semantic'])
  })

  it('未知键没有 url 时被忽略并给出诊断', () => {
    const { normalized, unknownKeys } = normalizeOverrides({ mystery: {} }, catalogIds)
    assert.deepEqual(normalized, {})
    assert.deepEqual(unknownKeys, ['mystery'])
    const plan = buildServerPlan(PKULAW_SERVERS, normalized, serverNameOf)
    const lines = planDiagnostics(plan, unknownKeys)
    assert.equal(plan.servers.length, PKULAW_SERVERS.length)
    assert.ok(!lines.some((line) => line.includes('mystery')), '未知键由 apply 单独告警')
  })

  it('未知键带 url 时作为额外服务登记', () => {
    const { normalized } = normalizeOverrides({ extra: { url: 'https://example.test/mcp' } }, catalogIds)
    const plan = buildServerPlan(PKULAW_SERVERS, normalized, serverNameOf)
    assert.equal(plan.servers.length, PKULAW_SERVERS.length + 1)
    const extra = plan.servers.at(-1)
    assert.equal(extra.id, 'extra')
    assert.equal(extra.url, 'https://example.test/mcp')
  })

  it('覆盖 url 只影响那一个服务', () => {
    const { normalized } = normalizeOverrides({ 'law-keyword': { url: 'https://staging.test/mcp-law/mcp' } }, catalogIds)
    const plan = buildServerPlan(PKULAW_SERVERS, normalized, serverNameOf)
    const overridden = plan.servers.find((server) => server.id === 'law-keyword')
    const untouched = plan.servers.find((server) => server.id === 'law-semantic')
    assert.equal(overridden.url, 'https://staging.test/mcp-law/mcp')
    assert.equal(untouched.url, 'https://apim-gateway.pkulaw.com/mcp-law-search-service/mcp')
  })

  it('全部关闭时给出明确诊断', () => {
    const allOff = Object.fromEntries(PKULAW_SERVERS.map((server) => [server.id, { enabled: false }]))
    const { normalized } = normalizeOverrides(allOff, catalogIds)
    const plan = buildServerPlan(PKULAW_SERVERS, normalized, serverNameOf)
    assert.equal(plan.servers.length, 0)
    assert.ok(planDiagnostics(plan).some((line) => line.includes('不会注册任何工具')))
  })
})

describe('服务器登记', () => {
  it('Authorization 只放凭据模板，不出现明文 Token', () => {
    const server = { id: 'law-keyword', serverName: 'law-keyword', url: 'https://apim-gateway.pkulaw.com/mcp-law/mcp', tools: [] }
    const entry = registrationOf(server, { credentialRef: 'PKULAW_MCP_TOKEN', toolCallTimeoutMs: 90_000 })
    assert.deepEqual(entry.headers, templateHeader('PKULAW_MCP_TOKEN'))
    assert.equal(entry.headers.Authorization, '${credential:PKULAW_MCP_TOKEN}')
    assert.equal(entry.transport, 'streamable-http')
    assert.equal(entry.url, server.url)
    assert.equal(entry.expandTemplates, true, '展开模板必须开启，失败诊断才会脱敏')
    assert.equal(entry.startupTimeoutMs, 30_000)
  })

  it('凭据引用名会原样进入模板', () => {
    assert.equal(templateHeader('OTHER_REF').Authorization, '${credential:OTHER_REF}')
  })
})

describe('接入状态提示词', () => {
  const ready = { credentialRef: 'PKULAW_MCP_TOKEN', locale: 'zh-CN', mode: 'ready', offline: [] }
  const unconfigured = { credentialRef: 'PKULAW_MCP_TOKEN', locale: 'zh-CN', mode: 'waiting', offline: [] }
  const connecting = { credentialRef: 'PKULAW_MCP_TOKEN', locale: 'zh-CN', mode: 'connecting', offline: [] }

  it('已接入时写清工具命名、成本与引用约定', () => {
    const text = renderGuidance(ready, 'auto')
    assert.match(text, /mcp__law-keyword__\*/, '工具名要写成 mcp__<服务名>__<工具名>')
    assert.ok(!text.includes('mcp__pkulaw__'), '不存在 mcp__pkulaw__*，不能那样写')
    assert.match(text, /积分|credits/)
    assert.match(text, /可信级别/)
  })

  it('未接入时给出 Token 获取入口，并要求不编造', () => {
    const text = renderGuidance(unconfigured, 'auto')
    assert.match(text, /PKULAW_MCP_TOKEN/)
    assert.match(text, /mcp\.pkulaw\.com\/console\/apps/)
    assert.match(text, /不要编造/)
  })

  it('连接中不说成未配置，也不说成已就绪', () => {
    const text = renderGuidance(connecting, 'auto')
    assert.match(text, /正在连接/)
  })

  it('英文界面给出英文提示词', () => {
    assert.match(renderGuidance({ ...ready, locale: 'en-US' }, 'auto'), /PKULaw MCP is connected/)
    assert.match(renderGuidance(ready, 'en'), /PKULaw MCP is connected/)
    assert.match(renderGuidance(unconfigured, 'en'), /not connected/)
  })

  it('不可用服务会被如实列出', () => {
    const text = renderGuidance(
      { ...ready, offline: [{ name: 'case-semantic', described: '等待凭据' }] },
      'zh',
    )
    assert.match(text, /检索司法案例-语义（case-semantic，等待凭据）/, '要给出产品名与服务名')
    assert.match(text, /不要假设可用/)
  })

  it('待凭据与连不上分开说，不替用户下「没有 Token」的结论', () => {
    const waiting = renderGuidance({ ...unconfigured, mode: 'waiting' }, 'zh')
    assert.match(waiting, /还没有 Access Token/)
    const down = renderGuidance(
      { ...unconfigured, mode: 'down', total: 14, offline: [{ name: 'law-keyword', described: '连接失败（gave-up）' }] },
      'zh',
    )
    assert.ok(!down.includes('还没有 Access Token'), '连不上时不能断言没有 Token')
    assert.match(down, /都没有连接成功/)
    assert.match(down, /apim-gateway\.pkulaw\.com/)
  })

  it('服务已在 MCP 设置里手配时，不说成「本插件已接入」', () => {
    const text = renderGuidance({ ...unconfigured, configuredElsewhere: ['law-keyword'] }, 'zh')
    assert.match(text, /设置 → MCP/)
    assert.match(text, /law-keyword/)
    assert.ok(!text.includes('尚未接入：凭据引用'), '不该再说成没有凭据')
    assert.match(renderGuidance({ ...unconfigured, configuredElsewhere: ['law-keyword'] }, 'en'), /Settings → MCP/)
  })
})
/**
 * 设置页 Token 表单的 Host 侧：`ctx.remote.pkulawTerminal` 背后的三个方法。
 *
 * 这里不启动 Cordis，只用假的 `credentials` / `mcpManager`：要验的是「Token
 * 只进凭据、不回传页面」和「探活结论如实转述」这两条契约本身。
 */
function fakeContext(initial = {}) {
  const store = new Map(Object.entries(initial))
  const calls = []
  const ctx = {
    credentials: {
      async describe(ref) {
        const configured = store.has(ref)
        return {
          configured,
          ...(configured ? { source: 'store', masked: 'pkulaw_****wxyz' } : {}),
          writable: true,
        }
      },
      async set(ref, value) {
        calls.push(['set', ref, value])
        store.set(ref, value)
      },
      async unset(ref) {
        calls.push(['unset', ref])
        store.delete(ref)
      },
    },
    mcpManager: {
      list() {
        return PKULAW_SERVERS.map((server) => ({
          name: serverNameOf(server.id),
          configured: false,
          status: store.has('PKULAW_MCP_TOKEN')
            ? { state: 'connected', toolCount: 2 }
            : { state: 'waiting-credentials' },
        }))
      },
      async probe(name) {
        return { ok: true, server: name, toolNames: ['a', 'b'], durationMs: 12.4 }
      },
    },
    provide(name) {
      calls.push(['provide', name])
      return () => {}
    },
  }
  return { ctx, store, calls }
}

describe('设置页 Token 表单的 Host 方法', () => {
  it('挂服务的钩子是 Cordis 真正会调用的那个符号', () => {
    // Cordis 的类插件只走 `new Class(ctx, config)` → initHooks → symbols.init，
    // 别的名字一律不调用。这条断言就是为了钉住这个事实：改成普通方法名，
    // 浏览器半侧 inject 的 remote.pkulawTerminal 会永远等不到命名空间。
    const hook = Symbol.for('cordis.init')
    assert.equal(typeof PkulawTerminal.prototype[hook], 'function')
    assert.equal(typeof PkulawTerminal.prototype.start, 'undefined', '别把钩子写成不会被调用的普通方法')
  })

  it('把服务挂到 pkulawTerminal，并暴露三个 Remote 端点', () => {
    const { ctx, calls } = fakeContext()
    const terminal = new PkulawTerminal(ctx, { ref: 'PKULAW_MCP_TOKEN', config: { credentialRef: 'PKULAW_MCP_TOKEN', servers: {} } })
    terminal[Symbol.for('cordis.init')]()

    assert.deepEqual(calls.filter((call) => call[0] === 'provide'), [['provide', PKULAW_REMOTE_NAMESPACE]])
    assert.deepEqual(Object.values(PKULAW_HOST_METHODS), ['status', 'saveToken', 'clearToken'])
    // 网关靠实例上的 typertRemote 发现命名空间。
    assert.equal(terminal.typertRemote.namespace, PKULAW_REMOTE_NAMESPACE)
  })

  it('原型上带有三个 direct marker，参数名能被网关读出', () => {
    const descriptor = Object.getOwnPropertyDescriptor(
      PkulawTerminal.prototype,
      '@deepseek-ai/dsh-typert-protocol/remote-methods',
    )?.value

    assert.equal(descriptor.version, 1)
    assert.deepEqual(descriptor.methods.map((method) => method.method), ['status', 'saveToken', 'clearToken'])
    assert.ok(descriptor.methods.every((method) => method.invocation.kind === 'direct'))
  })

  it('没有 Token 时如实报告「等凭据」', async () => {
    const { ctx } = fakeContext()
    const terminal = new PkulawTerminal(ctx, { ref: 'PKULAW_MCP_TOKEN', config: { credentialRef: 'PKULAW_MCP_TOKEN', servers: {} } })
    const status = await terminal.status()

    assert.equal(status.ok, true)
    assert.equal(status.token.configured, false)
    assert.equal(status.servers.waiting, PKULAW_SERVERS.length)
    assert.equal(status.servers.connected, 0)
    assert.equal(status.check, null)
    assert.equal(status.credentialRef, 'PKULAW_MCP_TOKEN')
    assert.match(status.consoleUrl, /mcp\.pkulaw\.com/)
  })

  it('保存 Token：只写凭据，回执里不含 Token 明文', async () => {
    const { ctx, store } = fakeContext()
    const terminal = new PkulawTerminal(ctx, { ref: 'PKULAW_MCP_TOKEN', config: { credentialRef: 'PKULAW_MCP_TOKEN', servers: {} } })
    const status = await terminal.saveToken('  Bearer secret-token-123  ')

    assert.equal(store.get('PKULAW_MCP_TOKEN'), 'secret-token-123', 'Bearer 前缀要去掉、空白要修掉')
    assert.equal(status.ok, true)
    assert.equal(status.token.configured, true)
    assert.equal(status.check.ok, true)
    assert.doesNotMatch(JSON.stringify(status), /secret-token-123/, 'Token 绝不能被回传给页面')
  })

  it('拒绝空 Token 与非可打印字符', async () => {
    const { ctx, store } = fakeContext()
    const terminal = new PkulawTerminal(ctx, { ref: 'PKULAW_MCP_TOKEN', config: { credentialRef: 'PKULAW_MCP_TOKEN', servers: {} } })

    assert.equal((await terminal.saveToken('   ')).code, 'empty')
    assert.equal((await terminal.saveToken('bad\u0007token')).code, 'invalid')
    assert.equal(store.has('PKULAW_MCP_TOKEN'), false, '被拒绝的 Token 不该写进凭据')
  })

  it('删除 Token 后重新读状态，而不是直接假定「未配置」', async () => {
    const { ctx, store } = fakeContext({ PKULAW_MCP_TOKEN: 'existing' })
    const terminal = new PkulawTerminal(ctx, { ref: 'PKULAW_MCP_TOKEN', config: { credentialRef: 'PKULAW_MCP_TOKEN', servers: {} } })

    assert.equal((await terminal.status()).token.configured, true)
    const status = await terminal.clearToken()

    assert.equal(store.has('PKULAW_MCP_TOKEN'), false)
    assert.equal(status.token.configured, false)
    assert.equal(status.check, null)
  })
})

/**
 * 浏览器半侧的加载契约。
 *
 * 这一组断言挡的是一类「完全静默」的故障：Plugin Manager 的详情页只在
 * `configLedger.bundles.has(包名)` 为真时才渲染 `plugins.bundle.config`，
 * 而这个集合来自带 `options.key` 的 slot 条目。slot 没登记 → 整块表单被
 * `null` 掉，既不报错也不在插件列表页留提示。所以「slot 一定能注册」必须是
 * 硬约束，不能被任何远程依赖拖住。
 */
const CLIENT_ENTRY = new URL('../client/index.js', import.meta.url)

/** 在最小 DOM 桩上执行 `client/index.js`，返回它注册给模块加载器的记录。 */
async function loadClientModule() {
  const previousWindow = globalThis.window
  const previousDocument = globalThis.document
  let captured
  globalThis.window = { __ModuleLoader__: { load: (registration) => { captured = registration } } }
  globalThis.document = {
    head: { appendChild() {} },
    documentElement: { appendChild() {} },
    createElement: () => ({ setAttribute() {}, remove() {} }),
    querySelectorAll: () => [],
  }
  try {
    await import(`${CLIENT_ENTRY.href}?probe=${Math.random()}`)
  } finally {
    globalThis.window = previousWindow
    globalThis.document = previousDocument
  }
  assert.ok(captured, 'client/index.js 必须调用 window.__ModuleLoader__.load')
  return captured
}

/** 构造 factory 需要的最小 React，以及一个记录性 ctx。 */
function harness() {
  const React = {
    createElement: (...args) => args,
    useState: (value) => [value, () => {}],
    useEffect() {},
    useCallback: (fn) => fn,
  }
  const record = { slots: [], waits: [], effects: [] }
  const makeContext = (remote) => ({
    effect(fn, label) {
      record.effects.push(label)
      const result = fn()
      return () => { if (typeof result === 'function') result() }
    },
    locale: { register() {}, bind: () => (key) => key },
    slots: {
      inject(_name, callback) { callback() },
      register(options) { record.slots.push(options.key); return () => {} },
    },
    inject(deps, callback) {
      record.waits.push(deps)
      if (remote !== undefined) callback({ ...makeContext(remote), remote }, true)
      return { dispose() {} }
    },
    ...(remote === undefined ? {} : { remote }),
  })
  return { React, record, makeContext }
}

describe('浏览器半侧的加载契约', () => {
  it('插件对象只 inject 真正必须的服务键，不把 remote 写死', async () => {
    const { factory, id } = await loadClientModule()
    assert.equal(id, 'dsh-pkulaw')
    const plugin = factory(() => ({}))

    assert.deepEqual(plugin.inject, ['slots', 'locale'])
    assert.ok(!plugin.inject.includes('remote'), 'remote 一旦写进 inject，slot 就会被远程挂载拖住')
  })

  it('remote 永远不到达时，Token 表单的 slot 依然注册', async () => {
    const { factory } = await loadClientModule()
    const { React, record, makeContext } = harness()
    const plugin = factory((name) => {
      if (name === 'react') return React
      throw new Error(`unexpected require: ${name}`)
    })

    // remote 缺失：ctx.inject 的回调不会被调用，模拟服务始终不到达。
    plugin.apply(makeContext(undefined))

    assert.deepEqual(record.slots, ['dsh-pkulaw'], '详情页靠这个 key 才会渲染配置区')
    assert.deepEqual(record.waits, [['remote']], 'remote 必须单独等待，而不是拖住 apply')
  })

  it('remote 就绪时同样先注册 slot，再去 mount Remote 贡献', async () => {
    const { factory } = await loadClientModule()
    const { React, record, makeContext } = harness()
    const plugin = factory((name) => {
      if (name === 'react') return React
      throw new Error(`unexpected require: ${name}`)
    })
    const mounted = []
    const remote = { $mount: (contribution) => { mounted.push(contribution); return Promise.resolve(() => {}) } }

    plugin.apply(makeContext(remote))
    await new Promise((resolve) => setTimeout(resolve, 0))

    assert.deepEqual(record.slots, ['dsh-pkulaw'])
    assert.equal(mounted.length, 1)
    assert.equal(mounted[0].package, 'dsh-pkulaw')
    assert.deepEqual(
      mounted[0].descriptors.map((descriptor) => `${descriptor.namespace}/${descriptor.method}`),
      ['pkulawTerminal/status', 'pkulawTerminal/saveToken', 'pkulawTerminal/clearToken'],
    )
    for (const descriptor of mounted[0].descriptors) {
      assert.equal(descriptor.service, PKULAW_REMOTE_NAMESPACE)
      assert.equal(descriptor.invocation.kind, 'direct')
      assert.equal(descriptor.result.mode, 'src-json', 'src-json 是唯一不需要 codec 工厂的合法取值')
    }
  })

  it('package.json 的 dsh.client.inject 不声明用不到的包', async () => {
    const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
    const inject = manifest.dsh.client.inject

    assert.equal(manifest.dsh.client.platform, 'web')
    assert.ok(Array.isArray(inject))
    // 这三项都曾写在这里：locale / remote 是服务键不是包名，api-remotes 也不是本插件
    // 的前置包。留着它们只会让 boot graph 多出解析不到的边。
    for (const stale of ['@deepseek-ai/dsh-client-locale', '@deepseek-ai/dsh-api-remotes']) {
      assert.ok(!inject.includes(stale), `${stale} 不是本插件的前置包`)
    }
    assert.ok(inject.includes('@deepseek-ai/dsh-client-ui-plugin-manager'), '详情页由它渲染')
  })

  it('Remote 挂载失败时，表单读到的是真实原因而不是「没有网关」', async () => {
    const { factory } = await loadClientModule()
    const { React, record, makeContext } = harness()
    const plugin = factory((name) => {
      if (name === 'react') return React
      throw new Error(`unexpected require: ${name}`)
    })
    // `$mount` 同步抛错：这时候 slot 里必须能读到这条错误，否则用户只看到
    // 一行泛泛的「无法通信」，还是不知道坏在哪。
    const remote = { $mount() { throw new Error('gateway rejected the contribution') } }
    let injectProps = null
    const ctx = makeContext(remote)
    const register = ctx.slots.register
    ctx.slots.register = (options) => {
      const dispose = register(options)
      // 详情页是在稍后渲染时才调 inject()，所以这里等一拍再读。
      setTimeout(() => { injectProps = options.inject() }, 0)
      return dispose
    }

    plugin.apply(ctx)
    await new Promise((resolve) => setTimeout(resolve, 10))

    assert.deepEqual(record.slots, ['dsh-pkulaw'])
    assert.equal(injectProps.remote, undefined, '挂载失败时命名空间不该存在')
    assert.equal(injectProps.remoteFailure.message, 'gateway rejected the contribution')
  })

  it('上一次挂载留下的失败不会粘在这一次成功挂载上', async () => {
    // 同一个模块里 `remoteFailure` 是共享状态：先失败一次，再成功挂载，
    // 若不清空，表单会一直显示上一条错误——用户会以为新装的还是坏的。
    const { factory } = await loadClientModule()
    const { React, makeContext } = harness()
    const plugin = factory((name) => {
      if (name === 'react') return React
      throw new Error(`unexpected require: ${name}`)
    })

    const readFailure = async (remote) => {
      let injected = null
      const ctx = makeContext(remote)
      const register = ctx.slots.register
      ctx.slots.register = (options) => {
        const dispose = register(options)
        setTimeout(() => { injected = options.inject() }, 0)
        return dispose
      }
      plugin.apply(ctx)
      await new Promise((resolve) => setTimeout(resolve, 10))
      return injected.remoteFailure
    }

    const first = await readFailure({ $mount() { throw new Error('first attempt failed') } })
    assert.equal(first.message, 'first attempt failed')

    const second = await readFailure({ $mount: () => Promise.resolve(() => {}) })
    assert.equal(second, null, '成功后不该还挂着上一次的错误')
  })
})
