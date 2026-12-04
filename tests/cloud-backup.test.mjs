/**
 * 云备份（薪云 dsh-xrxs-cloud）接入测试：node --test tests/
 *
 * 这里守的是三条最容易翻车的规则（见 dsh-xrxs-cloud 的接入说明书第六章）：
 * - 载荷里不能有时间戳之类的「每次都变」字段，否则服务端去重永远失效；
 * - 云端读回的内容要宽容解析（带信封的、裸 settings 的都要认），脏数据要能被拒；
 * - 设置页那一屏要真的把「备份 / 还原」按钮渲染出来（不是只有 host 半边接口）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import {
  CLOUD_FILE,
  CLOUD_SCHEMA,
  CLOUD_DEBOUNCE_MS,
  cloudPayload,
  settingsFromCloudPayload,
  cloudMessage,
} from '../index.js'

const here = dirname(fileURLToPath(import.meta.url))

/* -------------------------------------------------------------------------- */
/* Host 半区：载荷与解析                                                       */
/* -------------------------------------------------------------------------- */

test('cloudPayload: 只放业务数据，且同样内容逐字节一致（服务端靠它去重）', () => {
  const settings = { symbols: ['sh600519', 'hk00700'], pollSeconds: 1, enabled: true }
  const first = JSON.stringify(cloudPayload(settings))
  const second = JSON.stringify(cloudPayload({ ...settings, symbols: [...settings.symbols] }))
  assert.equal(first, second, '同样内容两次序列化必须完全一致，否则 deduped 永远为 false')

  const payload = JSON.parse(first)
  assert.equal(payload.kind, 'stock-ticker.watchlist')
  assert.equal(payload.schema, CLOUD_SCHEMA)
  assert.deepEqual(payload.settings.symbols, ['sh600519', 'hk00700'])
  assert.equal(payload.settings.pollSeconds, 1)
  assert.equal(payload.settings.enabled, true)

  // 时间戳/随机 id 混进来 = 每次都算「新内容」= 点一次备份多一个版本。
  for (const forbidden of ['savedAt', 'updatedAt', 'ts', 'timestamp', 'nonce', 'id']) {
    assert.equal(forbidden in payload, false, `载荷里不应有 ${forbidden}`)
    assert.equal(forbidden in payload.settings, false, `payload.settings 里不应有 ${forbidden}`)
  }
})

test('cloudPayload: 不改动调用方的数组（避免上游被悄悄 mutate）', () => {
  const symbols = ['sh600519']
  cloudPayload({ symbols, pollSeconds: 2, enabled: false })
  assert.deepEqual(symbols, ['sh600519'])
})

test('settingsFromCloudPayload: 认带信封的、也认裸 settings', () => {
  const enveloped = settingsFromCloudPayload({
    kind: 'stock-ticker.watchlist',
    schema: CLOUD_SCHEMA,
    settings: { symbols: ['sh600519', 'sz300750'], pollSeconds: 5, enabled: false },
  })
  assert.equal(enveloped.ok, true)
  assert.deepEqual(enveloped.settings.symbols, ['sh600519', 'sz300750'])
  assert.equal(enveloped.settings.pollSeconds, 5)
  assert.equal(enveloped.settings.enabled, false)

  const bare = settingsFromCloudPayload({ symbols: ['600519'] })
  assert.equal(bare.ok, true)
  assert.deepEqual(bare.settings.symbols, ['sh600519'], '裸写法也要走 normalizeSymbol 归一')
})

test('settingsFromCloudPayload: 拒绝不认识的内容，而不是猜一个空列表', () => {
  for (const bad of [null, undefined, 'text', 42, [], {}, { settings: { foo: 1 } }]) {
    const parsed = settingsFromCloudPayload(bad)
    assert.equal(parsed.ok, false, `应拒绝：${JSON.stringify(bad)}`)
    assert.equal(typeof parsed.reason, 'string')
    assert.ok(parsed.reason.length > 0)
  }
})

test('cloudMessage: 说明书里的错误码都翻成人话', () => {
  assert.match(cloudMessage({ code: 'NOT_AUTHORIZED' }), /AI 中台授权/)
  assert.match(cloudMessage({ code: 'PLUGIN_DATA_QUOTA_EXCEEDED' }), /配额/)
  assert.match(cloudMessage({ code: 'TIMEOUT' }), /超时/)
  assert.match(cloudMessage({ code: 'NETWORK' }), /网络/)
  // 未知错误码退回到原始 message，不要吞掉服务端说的话。
  assert.equal(cloudMessage({ code: 'SOMETHING_ELSE', message: '云端说不行' }), '云端说不行')
  assert.equal(cloudMessage(undefined), '云备份失败')
})

test('云备份节奏：文件名固定、防抖 10 秒（不是每次改动都上传）', () => {
  assert.equal(CLOUD_FILE, 'watchlist.json')
  assert.equal(CLOUD_DEBOUNCE_MS, 10_000)
})

/* -------------------------------------------------------------------------- */
/* Client 半区：设置页里真的有那两个按钮                                       */
/* -------------------------------------------------------------------------- */

const clientSource = readFileSync(join(here, '..', 'client.js'), 'utf8')

/**
 * 带「预设状态」的 React mock。
 *
 * SettingsPage 的 useState 初始值是这个组件的全部输入，所以按调用顺序喂一组值，
 * 就能把「云端可用 / 已展开还原面板」这些分支渲染出来——默认 mock（初始值恒为 null）
 * 只会走到 `!settings` 的早退分支，等于没测到新代码。
 */
function makeReactMock(states) {
  const Fragment = Symbol('Fragment')
  let index = 0
  return {
    Fragment,
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children }
    },
    useState(initial) {
      const preset = index < states.length ? states[index] : undefined
      index += 1
      if (preset !== undefined) return [preset, () => {}]
      return [typeof initial === 'function' ? initial() : initial, () => {}]
    },
    useEffect() {},
    useMemo(fn) { return fn() },
    useCallback(fn) { return fn },
    useRef(value) { return { current: value } },
  }
}

/** 在元素树里找第一个函数型组件元素（整页面板内嵌的设置页）。 */
function findComponentElement(node) {
  if (node === null || node === undefined || typeof node !== 'object') return null
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = findComponentElement(item)
      if (hit) return hit
    }
    return null
  }
  if (typeof node.type === 'function') return node
  for (const child of node.children ?? []) {
    const hit = findComponentElement(child)
    if (hit) return hit
  }
  return null
}

/** 渲染设置页，返回渲染出来的整棵元素树。 */
function renderSettingsPage(states) {
  let captured
  const windowMock = { __ModuleLoader__: { load(spec) { captured = spec } } }
  // eslint-disable-next-line no-new-func
  new Function('window', 'globalThis', clientSource)(windowMock, { ...globalThis, window: windowMock })
  assert.ok(captured, 'client.js 应调用 window.__ModuleLoader__.load')

  const mod = captured.factory((name) => {
    if (name === 'react') return makeReactMock(states)
    throw new Error(`unexpected require: ${name}`)
  })

  const registered = []
  const ctx = {
    get(name) { return name === 'layout' ? { selectPanel() {} } : undefined },
    effect() {},
    // bind 直接回 key：断言就看 key，不依赖具体文案，改了中文也不会误报。
    locale: { register() { return () => {} }, bind() { return key => key } },
    slots: {
      inject(_owner, factory) { factory() },
      register(options, component) { registered.push({ options, component }) },
    },
  }
  mod.apply(ctx)

  const page = registered.find(entry => entry.options.name === 'main')
  assert.ok(page, '缺少 main 槽位')
  // main 面板 → PanelPage（带标题与「返回对话」）→ 内嵌的 SettingsPage：逐层调到设置页本体。
  const panel = page.component()
  const section = panel.type(panel.props)
  const settings = findComponentElement(section)
  assert.ok(settings, '整页面板里应内嵌设置页组件')
  return settings.type(settings.props)
}

function collectText(node, out = []) {
  if (node === null || node === undefined || node === false || node === true) return out
  if (Array.isArray(node)) {
    for (const item of node) collectText(item, out)
    return out
  }
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node))
    return out
  }
  if (typeof node === 'object') {
    for (const child of node.children ?? []) collectText(child, out)
  }
  return out
}

/** SettingsPage 的 useState 顺序（改了这个组件就要同步这里）。 */
function settingsPageStates(overrides) {
  const base = [
    { symbols: ['sh600519', 'hk00700'], pollSeconds: 2, enabled: true }, // settings
    { phaseLabel: '盘中', quotes: [], live: false, pollSeconds: 2 }, // snapshot
    '', // input
    false, // resolving
    null, // note
    null, // saveError
    {
      available: true,
      fileName: 'watchlist.json',
      debounceSeconds: 10,
      autoPending: false,
      last: { version: 3, savedAt: '2026-12-01T01:52:00.000Z', deduped: false },
      localSymbols: 2,
      error: null,
      reason: null,
    }, // cloud
    null, // cloudBusy
    null, // cloudNote
    null, // cloudError
    false, // restoreOpen
    null, // versions
    null, // pickedVersion
    null, // pickedPreview
  ]
  return Object.assign(base, overrides ?? {})
}

test('设置页：云端可用时渲染「备份到云端 / 从云端还原」与上次备份时间', () => {
  const text = collectText(renderSettingsPage(settingsPageStates())).join('|')
  assert.match(text, /cloud\.title/)
  assert.match(text, /cloud\.backup/)
  assert.match(text, /cloud\.restore/)
  assert.match(text, /cloud\.statusLast/, '应显示上次备份时间，而不是永远「暂无备份」')
  assert.match(text, /cloud\.badgeReady/)
  // 还原面板没展开时不该出现确认按钮
  assert.doesNotMatch(text, /cloud\.confirmRestore/)
})

test('设置页：云端不可用时给出原因，而不是静默无按钮', () => {
  const states = settingsPageStates()
  states[6] = {
    available: false,
    debounceSeconds: 10,
    autoPending: false,
    last: null,
    localSymbols: 2,
    error: null,
    reason: '云备份服务未就绪（薪云插件未启用）',
  }
  const text = collectText(renderSettingsPage(states)).join('|')
  assert.match(text, /cloud\.unavailable/)
  assert.match(text, /薪云插件未启用/)
  assert.match(text, /cloud\.badgeOff/)
})

test('设置页：展开还原面板后列出云端版本，并能预览选中那份的股票', () => {
  const states = settingsPageStates()
  states[10] = true // restoreOpen
  states[11] = [
    { version: 3, size: 96, savedAt: '2026-12-01T01:52:00.000Z', sha256: 'a' },
    { version: 2, size: 88, savedAt: '2026-11-30T02:10:00.000Z', sha256: 'b' },
  ]
  states[12] = 2 // pickedVersion
  states[13] = { ok: true, version: 2, count: 1, symbols: ['sh600519'], savedAt: '2026-11-30T02:10:00.000Z' }

  const text = collectText(renderSettingsPage(states)).join('|')
  assert.match(text, /v3/)
  assert.match(text, /v2/)
  assert.match(text, /cloud\.confirmRestore/, '选中版本后必须有确认还原按钮')
  assert.match(text, /cloud\.previewCount/, '还原前要能看到这份里有几只股票')
})

test('设置页：预览为空的那份不给还原（按钮 disabled）', () => {
  const states = settingsPageStates()
  states[10] = true
  states[11] = [{ version: 2, size: 40, savedAt: '2026-11-30T02:10:00.000Z', sha256: 'b' }]
  states[12] = 2
  states[13] = { ok: true, version: 2, count: 0, symbols: [], savedAt: '2026-11-30T02:10:00.000Z' }

  const tree = renderSettingsPage(states)
  const text = collectText(tree).join('|')
  assert.match(text, /cloud\.confirmRestore/)

  // 找那个确认还原按钮，确认它是 disabled 的（空备份不能被还原回来）。
  const buttons = []
  const walk = (node) => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) { node.forEach(walk); return }
    if (node.type === 'button') buttons.push(node)
    for (const child of node.children ?? []) walk(child)
  }
  walk(tree)
  const confirm = buttons.find(button => (button.children ?? []).some(child => child === 'cloud.confirmRestore'))
  assert.ok(confirm, '应渲染出确认还原按钮')
  assert.equal(confirm.props.disabled, true, '空备份的确认按钮必须 disabled')
})