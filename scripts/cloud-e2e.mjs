/**
 * stock-ticker 云备份端到端自测（真云端、真令牌、真插件代码）
 *
 * 不经过浏览器：把 dsh-xrxs-cloud 与 stock-ticker 两个插件的 apply 跑在同一个
 * 假 Cordis ctx 上，然后直接调 /api/stock-ticker 的 RPC handler，验证：
 *   状态 → 手动备份 → 去重 → 版本列表 → 预览 → 自动备份（防抖）→ 还原 + 本地快照
 *   → 空列表不自动备份 → 空备份还原被拦下
 *
 * ⚠️ 会打真实云端、用真令牌（从 DSH 凭据库读，脚本不打印），并且**会清空该插件在
 * 云端的版本历史**（收尾只留一份与本地一致的最新备份）。所以：
 * - 不放进 `tests/`（`node --test tests/` 不该联网），要手动跑；
 * - 只在本机、本人账号下跑。
 *
 * 前置：profile 里已装好 dsh-xrxs-cloud 与 stock-ticker，且「薪人薪事令牌」已完成
 * AI 中台授权。
 *
 *   node scripts/cloud-e2e.mjs
 *   STK_PROFILE_NODE_MODULES=~/.xsh/profiles/web/node_modules node scripts/cloud-e2e.mjs
 */
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { createRequire } from 'node:module'

const PROFILE = process.env.STK_PROFILE_NODE_MODULES
  ?? join(homedir(), '.xsh', 'profiles', 'desktop', 'node_modules')
const require = createRequire(import.meta.url)
const yaml = require(join(PROFILE, 'js-yaml', 'index.js'))

const logLines = []
const log = (level, message) => logLines.push(`[${level}] ${message}`)

/** 假 Cordis ctx：只实现这两个插件真正用到的那几个面（provide/set/get/inject/effect）。 */
function createRuntime(name, initial = {}) {
  const services = new Map(Object.entries(initial))
  const disposers = []
  const make = () => {
    const base = {
      logger: {
        info: (m) => log('info', m),
        warn: (m) => log('warn', m),
        error: (m) => log('error', m),
        debug: () => {},
      },
      fiber: { name, runtime: { name } },
      provide(key) { if (!services.has(key)) services.set(key, undefined) },
      set(key, value) { services.set(key, value) },
      get(key) { return services.get(key) },
      effect(fn) {
        const dispose = fn()
        if (typeof dispose === 'function') disposers.push(dispose)
        return dispose
      },
      inject(names, callback) {
        if (!names.every((n) => services.get(n) !== undefined)) {
          log('inject', `${name}: ${names.join(',')} 未就绪，跳过`)
          return () => {}
        }
        return callback(make())
      },
    }
    // Cordis 里 ctx.set('cloud', v) 之后可以 `ctx.cloud` 直接取——插件代码就是这么写的。
    return new Proxy(base, {
      get(target, prop) {
        if (prop in target) return target[prop]
        if (typeof prop === 'string' && services.has(prop)) return services.get(prop)
        return undefined
      },
      has(target, prop) {
        return prop in target || (typeof prop === 'string' && services.has(prop))
      },
    })
  }
  return { ctx: make(), services, disposers }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function fail(message) {
  console.error(`\n❌ ${message}`)
  console.error(logLines.slice(-25).join('\n'))
  process.exit(1)
}

function ok(message) {
  console.log(`✅ ${message}`)
}

/* -------------------------------------------------------------------------- */
/* 1. 令牌                                                                     */
/* -------------------------------------------------------------------------- */

const creds = yaml.load(readFileSync(join(homedir(), '.xsh', '.credentials.yaml'), 'utf8'))
const tokenRecord = creds?.records?.['xrxs-dsh-auth/ai-token']?.payload
if (!tokenRecord?.token?.startsWith('xrxs_')) fail('凭据库里没有 AI 中台令牌（xrxs_ 前缀）')
ok(`AI 中台令牌就绪（用户 ${tokenRecord.user?.nickName ?? '?'}，平台 ${tokenRecord.platformURL}）`)

/* -------------------------------------------------------------------------- */
/* 2. 装载两个插件                                                             */
/* -------------------------------------------------------------------------- */

// 本地设置用真实的当前值（只读，不改宿主存储）。
const localStorage = { symbols: ['sh600519', 'hk00700'], pollSeconds: 1, enabled: true }
const state = { written: null }

const storageDomain = {
  async open(domain) {
    log('storage', `open ${domain.name}`)
    return {
      table(name) {
        return {
          get(key) { return name === 'settings' && key === 'settings' ? localStorage : undefined },
          async put(key, value) { state.written = value; Object.assign(localStorage, value) },
        }
      },
      async close() {},
    }
  },
}

const connection = {
  fetch: {
    async register(spec) {
      state.rpc = spec.fetch
      return () => {}
    },
  },
}

const runtime = createRuntime('stock-ticker', {
  xrxsAuth: { aiPlatformToken: async () => tokenRecord },
  storageDomain,
  connection,
})

const cloudPlugin = await import(join(PROFILE, 'dsh-xrxs-cloud', 'lib', 'index.js'))
cloudPlugin.apply(runtime.ctx)

const plugin = await import(join(PROFILE, 'stock-ticker', 'index.js'))
plugin.apply(runtime.ctx, { symbols: ['sh600519'], pollSeconds: 2, enabled: true })
await sleep(600) // 等 storageDomain.open / cloud inject 的回调落地

if (typeof state.rpc !== 'function') fail('RPC 路由没注册上（connection.fetch.register 未被调用）')
ok('两个插件装载完成，RPC 路由已注册')

async function rpc(method, payload) {
  const request = { json: async () => ({ method, payload: payload ?? null }) }
  const response = await state.rpc(request)
  const data = await response.json()
  return data.result ?? data
}

/* -------------------------------------------------------------------------- */
/* 3. 场景                                                                     */
/* -------------------------------------------------------------------------- */

// 3.1 状态：云端句柄可用
const status = await rpc('cloud')
if (!status?.ok) fail(`cloud 状态接口失败：${JSON.stringify(status)}`)
const info = status.value
if (info.available !== true) fail(`云备份不可用：${info.reason ?? info.error}`)
ok(`云状态可用（防抖 ${info.debounceSeconds}s，本地 ${info.localSymbols} 只）`)

// 3.2 手动备份
const backup1 = await rpc('backup')
if (!backup1?.ok || !backup1.value?.ok) fail(`手动备份失败：${JSON.stringify(backup1)}`)
ok(`手动备份成功：v${backup1.value.version} deduped=${backup1.value.deduped}`)

// 3.3 同样内容再备份一次 → 必须被去重（载荷里不能有时间戳）
const backup2 = await rpc('backup')
if (!backup2?.ok || !backup2.value?.ok) fail(`第二次备份失败：${JSON.stringify(backup2)}`)
if (backup2.value.deduped !== true) {
  fail('同样内容第二次备份没有被去重——载荷里混进了每次都变的字段（去重会永远失效）')
}
ok('去重生效：同样内容没有产生新版本')

// 3.4 版本列表
const versions1 = await rpc('cloudVersions')
if (!versions1?.ok) fail(`版本列表失败：${JSON.stringify(versions1)}`)
const list1 = versions1.value.versions ?? []
if (list1.length === 0) fail('云端版本列表为空')
ok(`云端版本数：${list1.length}（最新 v${list1[0].version}，${list1[0].savedAt}）`)

// 3.5 预览最新版
const preview = await rpc('cloudPreview', { version: list1[0].version })
if (!preview?.ok || !preview.value?.ok) fail(`预览失败：${JSON.stringify(preview)}`)
if (preview.value.count !== 2) fail(`预览股票数不对：期望 2，实际 ${preview.value.count}`)
ok(`预览 v${preview.value.version}：${preview.value.count} 只 ${preview.value.symbols.join('、')}`)

// 3.6 改设置 → 防抖后自动备份
const saved = await rpc('save', { symbols: ['sh600519'], pollSeconds: 1, enabled: true })
if (!saved?.ok) fail(`保存失败：${JSON.stringify(saved)}`)
ok('已把列表改成 1 只（模拟用户删掉一只）')

const mid = await rpc('cloud')
if (mid.value.autoPending !== true) fail('保存后 pending 标记没亮——自动备份没排上')
ok('自动备份已排队（pending）')

await sleep(11_500) // 跨过 10s 防抖
const versions2 = await rpc('cloudVersions')
const list2 = versions2.value.versions ?? []
if (list2.length <= list1.length) fail(`防抖后没有产生新版本（${list1.length} → ${list2.length}）`)
ok(`防抖后自动备份落地：${list1.length} → ${list2.length} 个版本`)

// 3.7 还原到「2 只」的那个版本
const target = list1[0].version
const restored = await rpc('restore', { version: target })
if (!restored?.ok || !restored.value?.ok) fail(`还原失败：${JSON.stringify(restored)}`)
if (restored.value.settings?.symbols?.length !== 2) {
  fail(`还原后的列表不对：${JSON.stringify(restored.value.settings)}`)
}
ok(`还原成功：v${target} → ${restored.value.settings.symbols.join('、')}`)

// 3.8 还原前必须先把本地现状另存
const backupPath = restored.value.backupPath
if (!backupPath || !existsSync(backupPath)) fail(`没有生成本地快照：${backupPath}`)
const snapshot = JSON.parse(readFileSync(backupPath, 'utf8'))
if (snapshot.settings.symbols.length !== 1) {
  fail(`本地快照内容不对（应是被覆盖前的 1 只）：${JSON.stringify(snapshot.settings)}`)
}
ok(`本地快照已生成且为被覆盖前的状态（${snapshot.settings.symbols.join('、')}）`)
console.log(`   快照：${backupPath}`)

// 3.9 空列表不自动备份（防误清空顶掉云端好数据）
const emptySave = await rpc('save', { symbols: [], pollSeconds: 1, enabled: true })
if (!emptySave?.ok) fail('清空列表失败')
await sleep(11_500)
const versions3 = (await rpc('cloudVersions')).value.versions ?? []
if (versions3.length !== list2.length) {
  fail(`空列表被自动备份了（${list2.length} → ${versions3.length}）——误清空会顶掉云端好数据`)
}
ok('空列表没有触发自动备份（防误清空顶掉云端数据）')

// 3.10 手动备份空列表：允许（明确意图），但要提醒
const emptyBackup = await rpc('backup')
if (emptyBackup.value?.ok !== true) fail(`手动备份空列表失败：${JSON.stringify(emptyBackup)}`)
if (!/空/.test(emptyBackup.value.note ?? '')) fail(`空备份没有给出提醒：${emptyBackup.value.note}`)
ok(`手动备份空列表被允许并提醒：${emptyBackup.value.note}`)

// 3.11 还原那份空备份必须被拦下
const blocked = await rpc('restore', { version: emptyBackup.value.version })
if (blocked.value?.ok !== false) fail(`空备份还原没有被拦下：${JSON.stringify(blocked)}`)
ok(`空备份还原被拦下：${blocked.value.message}`)

// 3.12 收尾：把云端历史清干净，只留一份「当前真实的本地配置」
const settingsFile = join(homedir(), '.xsh', 'storages', 'stock_ticker.json')
const realSettings = JSON.parse(readFileSync(settingsFile, 'utf8')).tables.settings.settings
log('cleanup', `真实本地配置：${realSettings.symbols.join('、')}`)

const store = runtime.services.get('cloud').for(runtime.ctx, { pluginKey: 'stock-ticker' })
try {
  await store.remove(plugin.CLOUD_FILE)
} catch (error) {
  log('cleanup', `remove 失败（继续）：${error?.message ?? error}`)
}
const finalSave = await rpc('save', realSettings)
if (!finalSave?.ok) fail('收尾恢复本地配置失败')
const finalBackup = await rpc('backup')
if (finalBackup.value?.ok !== true) fail(`收尾备份失败：${JSON.stringify(finalBackup)}`)

const finalVersions = (await rpc('cloudVersions')).value.versions ?? []
if (finalVersions.length !== 1) fail(`收尾后云端版本数应为 1，实际 ${finalVersions.length}`)
const finalPreview = await rpc('cloudPreview', { version: finalVersions[0].version })
if (finalPreview.value?.count !== realSettings.symbols.length) {
  fail(`收尾版本内容不对：${JSON.stringify(finalPreview.value)}`)
}
ok(`收尾完成：云端只剩 1 个版本（v${finalVersions[0].version}，${finalPreview.value.count} 只）`)

console.log('\n=== 全部通过 ===')
process.exit(0)