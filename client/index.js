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

    /** 本包的模块 id，也是 `<style data-plugin>` 的归属标记。 */
    const PLUGIN_ID = 'dsh-pkulaw'

    /** 槽位键：Plugin Manager 的组合包详情页按 npm 包名派发。 */
    const SLOT_KEY = 'dsh-pkulaw'

    /** Host 半侧发布的服务键，也是 Remote 线上命名空间（见 Host `PkulawTerminal`）。 */
    const REMOTE_NAMESPACE = 'pkulawTerminal'

    /**
     * 把 `mountRemote` 的失败记在模块级：槽位按调用时机读它，表单据此显示
     * 「无法通信」的**真实原因**，而不是只留一行 console.warn——用户看不到
     * DevTools 时，静默失败会被误当成「按钮坏了」。
     */
    let remoteFailure = null

    /**
     * 让 `ctx.remote.pkulawTerminal` 在浏览器里存在。
     *
     * 浏览器侧 `remote.<ns>` 只由「mount 过的 Remote 贡献」创建，`dsh-api-remotes`
     * 只会 mount 它在构建期选中的那些包，不会知道本插件；所以本插件得自己把
     * 同一份贡献交给网关。贡献只需要 `descriptors` 里的 namespace/method：
     * 调用时网关按这个域名派发回 Host，Host 再用自己的 `typertRemote` 绑定找到服务。
     *
     * 找不到网关时返回 `undefined`，表单照常渲染并说明「无法通信」，而不是让整个
     * 客户端插件卡在待定服务上——那会让 Token 表单一格都不出现。
     * @param ctx - 已经确定 `remote` 就绪的插件上下文。
     * @returns 卸载函数；未能挂载时为 `undefined`。
     */
    function mountRemote(ctx) {
      // 每次挂载都从「没失败」开始，否则上一个 profile 或上一次挂载留下的失败
      // 会一直挂在表单状态行上，把真正成功的那次也说成坏的。
      remoteFailure = null
      const remote = ctx.remote
      if (remote === undefined || typeof remote.$mount !== 'function') {
        remoteFailure = new Error('this build has no Remote gateway ($mount is missing)')
        return undefined
      }
      const methods = ['status', 'saveToken', 'clearToken']
      // 描述符必须能过 `typert` 的 `validateInvocation`：`id` 非空且全局唯一、
      // `service` 是服务键、`namespace`/`method` 是合法端点段名。注意 `id` 与
      // `service` 都不能含 `#`（`validateSegment` 明确拒绝）。
      // `result` 用 `src-json`：这是唯一不需要 `typeSymbol` + `create()` 的合法
      // 取值（`validateCodec` 见到它就放行）；写成 `strict` 却没有 codec 工厂会
      // 让整个 `$mount` 抛错，而错误只落在 console 里，表单便静默失效。
      const descriptors = methods.map((method) => ({
        id: `dsh-pkulaw.${method}`,
        service: REMOTE_NAMESPACE,
        namespace: REMOTE_NAMESPACE,
        method,
        invocation: { kind: 'direct' },
        parameters: [],
        cancellation: { parameter: 'signal' },
        result: { mode: 'src-json' },
      }))
      try {
        const mounting = remote.$mount({ package: 'dsh-pkulaw', descriptors })
        // `$mount` 返回卸载函数；失败时把原因留给表单，让它在界面上说出来。
        Promise.resolve(mounting).catch((error) => {
          remoteFailure = error
          console.warn('[dsh-pkulaw] mounting the terminal remote failed:', error)
        })
        return () => {
          Promise.resolve(mounting).then((dispose) => { if (typeof dispose === 'function') dispose() }, () => {})
        }
      } catch (error) {
        remoteFailure = error
        console.warn('[dsh-pkulaw] mounting the terminal remote failed:', error)
        return undefined
      }
    }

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
      remoteMissing: 'the plugin could not mount its Remote endpoint, so saving is impossible — reload the plugin and check the browser console',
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
      remoteMissing: '插件没能挂上 Remote 端点，保存无法进行——请重新加载插件并查看浏览器控制台',
    }

    /** 主题样式。 */
    const CSS = `
.pkulaw-token { display: flex; flex-direction: column; gap: 10px; width: 100%; min-width: 0; }
.pkulaw-token__heading { margin: 18px 0 0; font-size: 13px; line-height: 18px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.pkulaw-token__card {
  display: flex; flex-direction: column; gap: 10px; box-sizing: border-box;
  padding: 12px; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2);
}
.pkulaw-token__intro { margin: 0; font-size: 12.5px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.pkulaw-token__form { display: flex; flex-direction: column; gap: 10px; margin: 0; }
.pkulaw-token__field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.pkulaw-token__field label { font-size: 12px; line-height: 16px; font-weight: 500; color: var(--dsw-alias-label-primary); }
/* 输入框是这一页唯一的动作入口，边框用 l2 而不是 l1，聚焦时换成品牌色描边。 */
.pkulaw-token__field input {
  box-sizing: border-box; width: 100%; height: 34px; padding: 0 10px; margin: 0;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 6px;
  background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary);
  font: inherit; font-size: 13px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
.pkulaw-token__field input::placeholder { color: var(--dsw-alias-label-secondary); font-family: inherit; }
.pkulaw-token__field input:hover:not(:disabled) { border-color: var(--dsw-alias-border-l3); }
.pkulaw-token__field input:focus-visible {
  outline: none; border-color: var(--dsw-alias-brand-primary);
  box-shadow: 0 0 0 1px var(--dsw-alias-brand-primary);
}
.pkulaw-token__field input:disabled { opacity: 0.6; }
.pkulaw-token__row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
/* 按钮自己声明 align-self，别让 flex 列把它们拉成整行高。 */
.pkulaw-token__button {
  align-self: flex-start; flex: 0 0 auto;
  box-sizing: border-box; height: 30px; min-width: 84px; padding: 0 14px; margin: 0;
  display: inline-flex; align-items: center; justify-content: center;
  cursor: pointer; white-space: nowrap;
  border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 6px;
  background: var(--dsw-alias-bg-layer-1);
  /* 注意：不要把基础规则和主按钮共用 label-primary——浅色主题下
     label-primary 与 button-primary-fill 同为 rgb(15,17,21)。 */
  color: var(--dsw-alias-label-primary);
  font: inherit; font-size: 13px; line-height: 1;
}
/* 主按钮：填充与文字必须成对不同色，文字用 label-on-color（白/近白）。 */
.pkulaw-token .pkulaw-token__button[data-variant='primary'] {
  border-color: transparent;
  background: var(--dsw-alias-button-primary-fill);
  color: var(--dsw-alias-label-on-color);
  font-weight: 500;
}
.pkulaw-token .pkulaw-token__button[data-variant='primary']:hover:not(:disabled) {
  background: var(--dsw-alias-button-primary-hover);
}
.pkulaw-token .pkulaw-token__button:disabled { opacity: 0.55; cursor: default; }
.pkulaw-token .pkulaw-token__button:focus-visible {
  outline: 1px solid var(--dsw-alias-brand-primary); outline-offset: 2px;
}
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
     * 把样式表插进文档。
     *
     * 时机：**只能在 `apply()` 的 `ctx.effect` 里调用**，不要在 factory 里调用。
     * factory 执行时 DOM 未必就绪（`document` 可能存在而 `document.head` 还是
     * `undefined`），在那里抛错会让整个模块 import 失败、客户端插件停在
     * inactive，Token 表单整块不渲染。`apply` 有 fiber 生命周期保护，出错也能
     * 被 cordis 正常捕获与回收。
     *
     * 归属标记用 `data-plugin`，并先清掉自己留下的旧表：`dsh-client-modules`
     * 的 `removeOwnedStyles()` 只按 `data-plugin === id` 精确删除，热重载时若不
     * 主动去重，旧表会永久堆积、旧规则可能压住新规则（主按钮文字被同色覆盖
     * 就是这种症状）。
     * @returns 卸载函数；非浏览器环境或 DOM 未就绪时返回 `undefined`。
     */
    function installStyles() {
      if (typeof document === 'undefined' || document === null) return undefined
      // head 可能尚未建立（早期加载），退到 documentElement 再兜底一层。
      const root = document.head ?? document.documentElement
      if (root === undefined || root === null) return undefined
      const selector = `style[data-plugin="${PLUGIN_ID}"]`
      for (const stale of document.querySelectorAll(selector)) stale.remove()
      const style = document.createElement('style')
      style.setAttribute('data-plugin', PLUGIN_ID)
      style.textContent = CSS
      root.appendChild(style)
      return () => { style.remove() }
    }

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
      // `$mount` 失败时 `remote` 才是 `undefined`；把它和「还没就绪」区分开，
      // 否则点击会被静默吞掉，用户看不到任何解释。
      const mountError = typeof props.remoteFailure === 'string'
        ? props.remoteFailure
        : (props.remoteFailure !== null && props.remoteFailure !== undefined
          ? reasonOf(props.remoteFailure)
          : null)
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
        if (phase !== 'idle') return
        // 不再静默 return：Remote 没挂上时把原因说出来，否则这次点击什么都不发生。
        if (remote === undefined) {
          setNotice({
            tone: 'error',
            text: fill(t('errorPrefix'), { message: mountError ?? t('remoteMissing') }),
          })
          return
        }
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
        if (phase !== 'idle') return
        if (remote === undefined) {
          setNotice({
            tone: 'error',
            text: fill(t('errorPrefix'), { message: mountError ?? t('remoteMissing') }),
          })
          return
        }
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

      // Remote 没挂上时，状态行必须直说——这是「点了没反应」的根因所在，
      // 比任何「未配置」都好用。
      const unreachable = remote === undefined ? (mountError ?? t('remoteMissing')) : null

      const tone = unreachable !== null
        ? 'error'
        : failure !== null
          ? 'error'
          : (notice !== null ? notice.tone : (snapshot === null ? null : (stored ? 'ok' : 'warn')))
      const line = unreachable !== null
        ? fill(t('errorPrefix'), { message: unreachable })
        : failure !== null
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
        // 详情页的配置区不带标题，标题必须由表单自己给出。
        h('h4', { className: 'pkulaw-token__heading' }, t('title')),
        h('div', { className: 'pkulaw-token__card' },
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
        ),
      )
    }

    return {
      name: 'dsh-pkulaw-client',
      // 只声明确实由 DSH 客户端内核提供的服务键。`remote.<namespace>` 不能写在这里：
      // 那是「mount 之后才存在」的命名空间服务，写进 inject 会让 cordis 一直等它，
      // 整个客户端插件停在待定状态，Token 表单一格都不会渲染。
      //
      // 这里**故意不写 `remote`**：`slots` / `locale` 是插件真正必须先有的服务，
      // `remote` 只被 `mountRemote` 用到，晚几拍无妨。把它写进 inject 会让整个
      // `apply()` 一起等，一旦 `dsh-api-remotes` 没提供或来得晚，slot 就永远不登记，
      // 插件详情页里 `plugins.bundle.config` 那段直接 `null` 掉——既不报错也不留提示。
      // 所以 `remote` 由下面 `ctx.inject(['remote'], …)` 单独等待。
      inject: ['slots', 'locale'],

      /**
       * 注册 Token 表单。
       *
       * 顺序是硬约束：**先注册 slot，再去 mount Remote**。
       * Plugin Manager 的详情页只在 `configLedger.bundles.has(包名)` 时才渲染
       * `plugins.bundle.config` 这一段，而这个集合来自带 `options.key` 的 slot 条目；
       * slot 没登记，整块表单就不存在。所以任何可能失败的远程挂载都必须排在后面，
       * 失败也只体现在表单内的状态行，而不是让表单消失。
       * @param ctx - 客户端插件上下文。
       */
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'dsh-pkulaw: dictionaries')
        // 样式在 fiber 生命周期内插入：factory 阶段 DOM 可能还没就绪，那里抛错
        // 会让整个客户端插件 inactive、表单一格都不渲染。
        ctx.effect(() => installStyles(), 'dsh-pkulaw: styles')

        // 1) 先把表单挂进详情页。这一步不依赖 `remote`，因此必须无条件成功。
        ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config',
          key: SLOT_KEY,
          locale: NS,
          // 命名空间可能比槽位晚就绪（mount 是异步的），所以这里按调用时机取值，
          // 取不到就交 `undefined`，表单会显示「无法通信」而不是崩溃。
          inject: () => ({
            remote: ctx.remote?.[REMOTE_NAMESPACE],
            remoteFailure,
          }),
        }, TokenForm))

        // 2) 再等 `remote` 就绪并挂载我们的 Remote 贡献。单独 inject 的 fiber 让
        //    `slots` / `locale` 面的 `apply()` 立刻完成，不会和远程挂载绑在一起失败。
        ctx.inject(['remote'], (remoteCtx) => {
          remoteCtx.effect(() => mountRemote(remoteCtx), 'dsh-pkulaw: terminal remote')
        })
      },
    }
  },
})