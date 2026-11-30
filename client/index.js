/**
 * 北大法宝插件在 Web 设置页里的 Token 表单（浏览器半侧）。
 *
 * 客户端模块系统只把 `exports["./client"]` 指向的这个文件当作浏览器半导出：
 * 它必须是一段执行 `window.__ModuleLoader__.load({ id, factory })` 的脚本，
 * id 等于包名，factory 返回浏览器插件（`{ name, inject, apply }`）。
 *
 * 几条硬约束：
 *
 * 1) 不 import 任何 Harness 客户端包——primitives 的类名与实现会随版本变化。
 *    控件自己写，样式只用 `--dsw-alias-*` 主题变量，类名统一 `pkulaw-token` 前缀。
 * 2) Token 的读写全在 Host 半侧。这里只调 Remote 端点
 *    `ctx.remote.pkulawTerminal.{status,saveToken,clearToken}`；Token 明文只
 *    单向送出，永远不回显，页面拿到的只有「有没有、来自哪层、能否写、探活结论」。
 * 3) 文案走 DSH 界面语言：`ctx.locale.register(NS, …)` + 槽位的 `locale: NS`，
 *    槽位会把绑定好的 `t` 作为 prop 交给组件。
 *
 * @module dsh-pkulaw/client
 */

window.__ModuleLoader__.load({
  id: 'dsh-pkulaw',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** 文案命名空间。 */
    const NS = 'dsh-pkulaw'

    /** 槽位键：Plugin Manager 的组合包详情页按 npm 包名派发。 */
    const SLOT_KEY = 'dsh-pkulaw'

    /** 文案表。 */
    const en = {
      title: 'Access token',
      intro: 'Every PKULaw service uses the same access token. It is stored in the DSH credential store — never in plugin configuration — and is not shown again after saving.',
      fieldLabel: 'Access token',
      placeholder: 'Paste the access token from mcp.pkulaw.com',
      save: 'Save token',
      saving: 'Saving…',
      clear: 'Remove token',
      clearing: 'Removing…',
      getToken: 'Get an access token',
      configured: 'A token is stored.',
      configuredMasked: 'Stored token: {masked}',
      notConfigured: 'No token is stored yet, so every PKULaw service is waiting for credentials and no PKULaw tool exists.',
      readOnly: 'This profile cannot write credentials. Set the token outside the app instead — for example as the {ref} environment variable — then restart DSH.',
      checkOk: 'Token accepted: {server} answered with {tools} tool(s) in {ms} ms.',
      checkFailed: 'The token was saved, but the check failed at {stage}: {message}',
      saved: 'Saved. PKULaw services reconnect on their own.',
      cleared: 'Stored token removed.',
      empty: 'Enter a token first.',
      summary: 'Access token: {state}',
      summaryConfigured: 'configured',
      summaryMissing: 'not configured',
      state: 'Connected: {connected} of {total} services.',
      errorPrefix: 'Could not reach the plugin: {message}',
    }

    const zh = {
      title: 'Access Token',
      intro: '所有法宝服务共用同一个 Access Token。Token 保存在 DSH 凭据存储里，不写入插件配置，保存后不再回显。',
      fieldLabel: 'Access Token',
      placeholder: '粘贴 mcp.pkulaw.com 上的 Access Token',
      save: '保存 Token',
      saving: '保存中…',
      clear: '删除 Token',
      clearing: '删除中…',
      getToken: '获取 Access Token',
      configured: '已保存 Token。',
      configuredMasked: '已保存的 Token：{masked}',
      notConfigured: '尚未保存 Token，因此所有法宝服务都在等凭据，也没有任何法宝工具可用。',
      readOnly: '当前 profile 不允许写凭据。请在应用外设置 Token——例如设置 {ref} 环境变量——再重启 DSH。',
      checkOk: 'Token 有效：{server} 返回了 {tools} 个工具，用时 {ms} 毫秒。',
      checkFailed: 'Token 已保存，但核对在 {stage} 阶段失败：{message}',
      saved: '已保存，法宝服务会自行重连。',
      cleared: '已删除保存的 Token。',
      empty: '请先填写 Token。',
      summary: 'Access Token：{state}',
      summaryConfigured: '已配置',
      summaryMissing: '未配置',
      state: '已连接 {connected}/{total} 个服务。',
      errorPrefix: '无法与插件通信：{message}',
    }

    /** 主题样式。 */
    const CSS = `
.pkulaw-token { display: flex; flex-direction: column; gap: 10px; width: 100%; min-width: 0; }
.pkulaw-token__intro { margin: 0; font-size: 12.5px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.pkulaw-token__form { display: flex; flex-direction: column; gap: 10px; margin: 0; }
.pkulaw-token__field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.pkulaw-token__field label { font-size: 12px; line-height: 16px; color: var(--dsw-alias-label-secondary); }
.pkulaw-token__field input {
  box-sizing: border-box; width: 100%; height: 32px; padding: 0 10px; margin: 0;
  border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 6px;
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary);
  font: inherit; font-size: 13px;
}
.pkulaw-token__field input::placeholder { color: var(--dsw-alias-label-secondary); }
.pkulaw-token__field input:focus-visible { outline: 1px solid var(--dsw-alias-brand-primary); outline-offset: -1px; }
.pkulaw-token__field input:disabled { opacity: 0.6; }
.pkulaw-token__row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.pkulaw-token__button {
  height: 32px; padding: 0 12px; margin: 0; cursor: pointer; white-space: nowrap;
  border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 6px;
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary);
  font: inherit; font-size: 13px;
}
.pkulaw-token__button[data-variant='primary'] {
  border-color: transparent; background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base);
}
.pkulaw-token__button:disabled { opacity: 0.55; cursor: default; }
.pkulaw-token__button:focus-visible { outline: 1px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.pkulaw-token__link { font-size: 13px; color: var(--dsw-alias-brand-primary); text-decoration: none; }
.pkulaw-token__link:hover { text-decoration: underline; }
.pkulaw-token__line { margin: 0; font-size: 12.5px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.pkulaw-token__line[data-tone='ok'] { color: var(--dsw-alias-state-success-primary); }
.pkulaw-token__line[data-tone='warn'] { color: var(--dsw-alias-state-warn-primary); }
.pkulaw-token__line[data-tone='error'] { color: var(--dsw-alias-state-error-primary); }
.pkulaw-token__badge { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.pkulaw-token__dot { width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); }
.pkulaw-token__dot[data-tone='ok'] { background: var(--dsw-alias-state-success-primary); }
.pkulaw-token__dot[data-tone='warn'] { background: var(--dsw-alias-state-warn-primary); }
.pkulaw-token__dot[data-tone='error'] { background: var(--dsw-alias-state-error-primary); }
`

    /**
     * 极简插值：把 `{name}` 换成参数值。
     * @param template - 含占位符的文案。
     * @param values - 占位符取值。
     * @returns 替换后的文案；缺参数时保留占位符。
     */
    function fill(template, values) {
      return String(template).replace(/\{(\w+)\}/g, (whole, key) => {
        const value = values[key]
        return value === undefined ? whole : String(value)
      })
    }

    /**
     * 把任意失败整理成一句话。
     * @param error - 抛出的值（Remote 失败对象也走这里）。
     * @returns 说明文本。
     */
    function reasonOf(error) {
      if (error !== null && typeof error === 'object') {
        if (typeof error.message === 'string' && error.message !== '') return error.message
        if (typeof error.code === 'string') return error.code
      }
      return String(error)
    }

    /** 表单控件的共享按钮元素。 */
    function button(props) {
      const { variant, children, ...rest } = props
      return h('button', {
        type: 'button',
        className: 'pkulaw-token__button',
        ...(variant === undefined ? {} : { 'data-variant': variant }),
        ...rest,
      }, children)
    }

    /**
     * Token 表单本体。
     *
     * `view === 'summary'` 时只渲染一行结论，`view === 'page'` 才渲染完整表单；
     * `t` 由槽位按 `locale: NS` 绑定后传入。
     * @param props - 槽位属性：`view`、`t`、`remote`。
     */
    function TokenForm(props) {
      const t = typeof props.t === 'function' ? props.t : (key, values) => fill(key, values ?? {})
      const remote = props.remote
      const [data, setData] = React.useState(null)
      const [failure, setFailure] = React.useState(null)
      const [token, setToken] = React.useState('')
      const [phase, setPhase] = React.useState('idle')
      const [notice, setNotice] = React.useState(null)

      /** 读 Host 状态；失败时把原因留在 `failure`，表单仍然可用（保存会再试）。 */
      const read = React.useCallback(async () => {
        if (remote === undefined) return
        try {
          const answer = await remote.status()
          if (answer.ok === true) {
            setData(answer.value)
            setFailure(null)
          } else {
            setFailure(reasonOf(answer.error))
          }
        } catch (error) {
          setFailure(reasonOf(error))
        }
      }, [remote])

      // 打开页面读一次：表单要说明「已配置 / 未配置」，不能靠猜。
      React.useEffect(() => { void read() }, [read])

      const snapshot = data !== null && data.ok === true ? data : null
      const stored = snapshot !== null && snapshot.token.configured === true
      const writable = snapshot === null ? true : snapshot.token.writable !== false
      const ref = snapshot !== null && typeof snapshot.credentialRef === 'string' ? snapshot.credentialRef : 'PKULAW_MCP_TOKEN'

      /** 保存 Token：Host 写凭据并立刻探活，页面只负责把结论摆出来。 */
      const save = async (event) => {
        event.preventDefault()
        if (phase !== 'idle' || remote === undefined) return
        if (token.trim() === '') { setNotice({ tone: 'error', text: t('empty') }); return }
        setPhase('saving')
        setNotice(null)
        try {
          const answer = await remote.saveToken(token)
          if (answer.ok === true) {
            setData(answer.value)
            setFailure(null)
            setToken('')
            setNotice({ tone: 'ok', text: t('saved') })
          } else {
            setNotice({ tone: 'error', text: fill(t('errorPrefix'), { message: reasonOf(answer.error) }) })
          }
        } catch (error) {
          setNotice({ tone: 'error', text: fill(t('errorPrefix'), { message: reasonOf(error) }) })
        } finally {
          setPhase('idle')
        }
      }

      /** 删除已保存的 Token；同名环境变量可能重新生效，所以重新读一次状态。 */
      const clear = async (event) => {
        event.preventDefault()
        if (phase !== 'idle' || remote === undefined) return
        setPhase('clearing')
        setNotice(null)
        try {
          const answer = await remote.clearToken()
          if (answer.ok === true) {
            setData(answer.value)
            setFailure(null)
            setNotice({ tone: 'ok', text: t('cleared') })
          } else {
            setNotice({ tone: 'error', text: fill(t('errorPrefix'), { message: reasonOf(answer.error) }) })
          }
        } catch (error) {
          setNotice({ tone: 'error', text: fill(t('errorPrefix'), { message: reasonOf(error) }) })
        } finally {
          setPhase('idle')
        }
      }

      // 摘要视图：一行结论。
      if (props.view === 'summary') {
        const state = failure !== null
          ? t('summaryMissing')
          : stored ? t('summaryConfigured') : t('summaryMissing')
        const tone = failure !== null ? 'error' : stored ? 'ok' : 'warn'
        return h('span', { className: 'pkulaw-token__badge' },
          h('span', { className: 'pkulaw-token__dot', 'data-tone': tone }),
          fill(t('summary'), { state }),
        )
      }

      const tone = failure !== null
        ? 'error'
        : (notice !== null ? notice.tone : (snapshot === null ? null : (stored ? 'ok' : 'warn')))
      const line = failure !== null
        ? fill(t('errorPrefix'), { message: failure })
        : notice !== null
          ? notice.text
          : snapshot === null
            ? null
            : stored
              ? (typeof snapshot.token.masked === 'string' && snapshot.token.masked !== ''
                ? fill(t('configuredMasked'), { masked: snapshot.token.masked })
                : t('configured'))
              : t('notConfigured')
      const probe = snapshot === null || snapshot.check === null || snapshot.check === undefined
        ? null
        : snapshot.check

      return h('div', { className: 'pkulaw-token' },
        h('p', { className: 'pkulaw-token__intro' }, t('intro')),
        !writable && snapshot !== null
          ? h('p', { className: 'pkulaw-token__line', 'data-tone': 'warn' }, fill(t('readOnly'), { ref }))
          : null,
        h('form', { className: 'pkulaw-token__form', onSubmit: save, noValidate: true },
          h('div', { className: 'pkulaw-token__field' },
            h('label', { htmlFor: 'pkulaw-token-input' }, t('fieldLabel')),
            h('input', {
              id: 'pkulaw-token-input',
              name: 'pkulaw-access-token',
              type: 'password',
              autoComplete: 'off',
              autoCorrect: 'off',
              autoCapitalize: 'off',
              spellCheck: false,
              value: token,
              placeholder: t('placeholder'),
              disabled: phase !== 'idle' || !writable,
              onChange: (event) => { setToken(String(event.target.value)) },
            }),
          ),
          h('div', { className: 'pkulaw-token__row' },
            button({
              variant: 'primary',
              type: 'submit',
              disabled: phase !== 'idle' || !writable,
            }, phase === 'saving' ? t('saving') : t('save')),
            stored
              ? button({ type: 'button', disabled: phase !== 'idle' || !writable, onClick: clear },
                phase === 'clearing' ? t('clearing') : t('clear'))
              : null,
            snapshot !== null && typeof snapshot.consoleUrl === 'string'
              ? h('a', {
                className: 'pkulaw-token__link',
                href: snapshot.consoleUrl,
                target: '_blank',
                rel: 'noreferrer noopener',
              }, t('getToken'))
              : null,
          ),
        ),
        line === null ? null : h('p', { className: 'pkulaw-token__line', ...(tone === null ? {} : { 'data-tone': tone }) }, line),
        probe === null
          ? null
          : h('p', {
            className: 'pkulaw-token__line',
            'data-tone': probe.ok === true ? 'ok' : 'error',
          }, probe.ok === true
            ? fill(t('checkOk'), { server: probe.server, tools: probe.toolCount, ms: Math.round(probe.durationMs) })
            : fill(t('checkFailed'), { stage: probe.stage ?? 'probe', message: probe.message ?? '' })),
        snapshot === null
          ? null
          : h('p', { className: 'pkulaw-token__line' }, fill(t('state'), {
            connected: snapshot.servers.connected,
            total: snapshot.servers.total,
          })),
      )
    }

    return {
      name: 'dsh-pkulaw-client',
      // `remote.pkulawTerminal` 是 Host 半侧 PkulawTerminal 服务发布的命名空间；
      // 声明在 inject 里，槽位才会在命名空间就绪时渲染。
      inject: ['slots', 'locale', 'remote', 'remote.pkulawTerminal'],

      /**
       * 注册 Token 表单。
       *
       * 键是 bundle 的 npm 包名 `dsh-pkulaw`：Plugin Manager 的组合包详情页会
       * 在描述与行列表之间渲染它。
       * @param ctx - 客户端插件上下文。
       */
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'dsh-pkulaw: dictionaries')
        ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config',
          key: SLOT_KEY,
          locale: NS,
          inject: () => ({ remote: ctx.remote.pkulawTerminal }),
        }, TokenForm))
      },
    }
  },
})