/**
 * Client 半区冒烟测试：在 Node 里用最小 mock 环境执行 client.js 的 factory 与 apply，
 * 验证注册逻辑、slot 选项、组件函数首次调用都不抛错（浏览器里跑不起来的主要风险点）。
 *
 * 用法：node --test tests/          （随引擎测试一起跑）
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const source = readFileSync(join(here, '..', 'client.js'), 'utf8')

/** 最小 React mock：足够跑组件函数体，不做真实渲染。 */
function makeReactMock() {
  const Fragment = Symbol('Fragment')
  return {
    Fragment,
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children }
    },
    useState(initial) {
      return [typeof initial === 'function' ? initial() : initial, () => {}]
    },
    useEffect() {},
    useMemo(fn) { return fn() },
    useCallback(fn) { return fn },
    useRef(value) { return { current: value } },
  }
}

/** 执行 client.js，返回它交给 __ModuleLoader__.load 的模块对象。 */
function loadClientModule() {
  let captured
  const windowMock = {
    __ModuleLoader__: { load(spec) { captured = spec } },
  }
  // eslint-disable-next-line no-new-func
  const run = new Function('window', 'globalThis', source)
  run(windowMock, { ...globalThis, window: windowMock })
  assert.ok(captured, 'client.js 应调用 window.__ModuleLoader__.load')
  const react = makeReactMock()
  const mod = captured.factory(name => {
    if (name === 'react') return react
    throw new Error(`unexpected require: ${name}`)
  })
  return { spec: captured, mod }
}

test('client.js 声明包名 id，并导出 apply', () => {
  const { spec, mod } = loadClientModule()
  assert.equal(spec.id, 'stock-ticker')
  assert.equal(typeof mod.apply, 'function')
})

test('client 插件必须声明 slots/locale 的 inject', () => {
  // Client 侧 Cordis 同样有 inject 门控：未声明就访问 ctx.slots 会抛
  // 'cannot get property "slots" without inject' → client entry 变 failed →
  // 宿主 renderer 的 boot 检查失败（整个 App 起不来）。此断言防止回归。
  const { mod } = loadClientModule()
  assert.ok(Array.isArray(mod.inject), 'client plugin 必须导出 inject 数组')
  assert.ok(mod.inject.includes('slots'), "inject 必须包含 'slots'")
  assert.ok(mod.inject.includes('locale'), "inject 必须包含 'locale'")
})

test('apply 注册标题栏胶囊、左上角入口与整页配置三个槽位，且翻译可用', () => {
  const { mod } = loadClientModule()
  const slots = []
  const injections = []
  const ctx = {
    get(name) { return name === 'layout' ? { selectPanel() {} } : undefined },
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') dispose },
    locale: {
      register() { return () => {} },
      bind() {
        const zh = { 'meta.title': '自选行情' }
        return key => zh[key] ?? key
      },
    },
    slots: {
      inject(owner, factory) { injections.push([owner, factory]) },
      register(options, component) { slots.push({ options, component }); return () => {} },
    },
  }

  mod.apply(ctx)

  assert.deepEqual(injections.map(([owner]) => owner), [
    'conversation.session.header.utilities',
    'sidebar.panellist',
    'main',
  ])
  for (const [, factory] of injections) factory()
  assert.equal(slots.length, 3)

  const bySlot = new Map(slots.map(entry => [entry.options.name, entry]))
  const seat = bySlot.get('conversation.session.header.utilities')
  assert.ok(seat, '缺少槽位 conversation.session.header.utilities')
  assert.equal(seat.options.id, 'stock-ticker')
  assert.equal(typeof seat.options.order, 'number')
  // 排在宿主自带的「后台任务」(-10) 与会话「⋯」之间，也就是胶囊在右、后台任务在左。
  assert.ok(seat.options.order > -5, '胶囊应排在「后台任务」之后')
  assert.equal(seat.options.label(), '自选行情', '标题栏胶囊的 label 应解析为中文标题')

  const entry = bySlot.get('sidebar.panellist')
  assert.ok(entry, '缺少槽位 sidebar.panellist')
  assert.equal(entry.options.id, 'stock-ticker', '入口 id 应为包名')
  assert.equal(typeof entry.options.order, 'number')
  assert.ok(entry.options.order < 0, '左上角入口应排在核心导航之前')
  assert.equal(entry.options.label(), '自选行情', '入口 label 应解析为中文标题')

  const panel = bySlot.get('main')
  assert.ok(panel, '缺少槽位 main')
  assert.equal(panel.options.key, entry.options.id, 'main 的 key 应与入口 id 同名')
  assert.ok(panel.component(), 'main 面板应返回设置页元素')
})

test('三个槽位组件首次调用不抛错', () => {
  const { mod } = loadClientModule()
  const slots = []
  const ctx = {
    get(name) { return name === 'layout' ? { selectPanel() {} } : undefined },
    effect() {},
    locale: { register() { return () => {} }, bind() { return key => key } },
    slots: {
      inject(_owner, factory) { factory() },
      register(options, component) { slots.push({ options, component }) },
    },
  }
  mod.apply(ctx)
  for (const { options, component } of slots) {
    // 所有槽位都不需要外部 props：标题栏胶囊 / 入口图标由 shell 注入，main 面板自取页面。
    const element = component({ size: 18, active: false })
    assert.ok(element, `${options.name} 组件应返回元素`)
    // 模拟 React 调度一次函数组件体；图标这类直接返回 host 元素（svg）的槽位到此为止。
    if (typeof element.type !== 'function') continue
    const rendered = element.type(element.props)
    assert.ok(rendered, `${options.name} 组件体应返回元素`)
  }
})
