/**
 * stock-ticker 云备份端到端自测（真云端、真令牌、真插件代码）
 *
 * 不经过浏览器：把 dsh-xrxs-cloud 与 stock-ticker 两个插件的 apply 跑在同一个
 * 假 Cordis ctx 上，然后直接调 /api/stock-ticker 的 RPC handler，验证：
 *   状态 → 手动备份 → 去重 → 版本列表 → 预览 → 自动备份（防抖）→ 还原 + 本地快照
 *   → 空列表不自动备份 → 空备份还原被拦下 → 重启后能认出云端已有备份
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
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function fail(message) {
  console.error(`\n❌ ${message}`)
  console.error(logLines.slice(-30).join('\n'))
  process.exit(1)
}

const ok = (message) => console.log(`✅ ${message}`)

/* -------------------------------------------------------------------------- */
/* 令牌（只进内存，不打印）                                                    */
/* -------------------------------------------------------------------------- */

const creds = yaml.load(readFileSync(join(homedir(), '.xsh', '.credentials.yaml'), 'utf8'))
const tokenRecord = creds?.records?.['xrxs-dsh-auth/ai-token']?.payload
if (!tokenRecord?.token?.startsWith('xrxs_')) fail('凭据库里没有 AI 中台令牌（xrxs_ 前缀）')
ok(`AI 中台令牌就绪（用户 ${tokenRecord.user?.nickName ?? '?'}，平台 ${tokenRecord.platformURL}）`)

/* -------------------------------------------------------------------------- */
/* 假 Cordis ctx + 装载两个插件                                                */
/* -------------------------------------------------------------------------- */

const cloudPlugin = await import(join(PROFILE, 'dsh-xrxs-cloud', 'lib', 'index.js'))
const plugin = await import(join(PROFILE, 'stock-ticker', 'index.js'))

/**
 * 起一个「和 App 里一样」的插件实例：
 * 假 ctx 只实现这两个插件真正用到的面（provide/set/get/inject/effect），
 * 服务通过 Proxy 暴露成 ctx.xxx —— 插件代码里就是那么取的。
 */
async function boot({ settings }) {
  const services = new Map([
    ['xrxsAuth', { aiPlatformToken: async () => tokenRecord }],
  ])
  const local = { ...settings }
  const written = { settings: null }

  const make = () => {
    const base = {
      logger: {
        info: (m) => log('info', m),
        warn: (m) => log('warn', m),
        error: (m) => log('error', m),
        debug: () => {},
      },
      fiber: { name: 'stock-ticker', runtime: { name: 'stock-ticker' } },
      provide(key) { if (!services.has(key)) services.set(key, undefined) },
      set(key, value) { services.set(key, value) },
      get(key) { return services.get(key) },
      effect(fn) {
        const dispose = fn()
        return dispose
      },
      inject(names, callback) {
        if (!names.every((n) => services.get(n) !== undefined)) return () => {}
        return callback(make())
      },
    }
    return new Proxy(base, {
      get(target, prop) {
        if (prop in target) return target[prop]
        if (typeof prop === 'string' && services.has(prop)) return services.get(prop)
        return undefined
      },
    })
  }

  services.set('storageDomain', {
    async open(domain) {
      log('storage', `open ${domain.name}`)
      return {
        table() {
          return {
            get() { return local },
            async put(_key, value) { written.settings = value; Object.assign(local, value) },
          }
        },
        async close() {},
      }
    },
  })
  services.set('connection', {
    fetch: {
      async register(spec) {
        services.set('__rpc', spec.fetch)
        return () => {}
      },
    },
  })

  const ctx = make()
  cloudPlugin.apply(ctx)
  plugin.apply(ctx, settings)
  await sleep(700) // 等 storageDomain.open / cloud inject 的回调落地

  const rpc = async (method, payload) => {
    const handler = services.get('__rpc')
    if (typeof handler !== 'function') fail('RPC 路由没注册上（connection.fetch.register 未被调用）')
    const response = await handler({ json: async () => ({ method, payload: payload ?? null }) })
    const data = await response.json()
    return data.result ?? data
  }

  return { rpc, local, written, services }
}

/* -------------------------------------------------------------------------- */
/* 场景                                                                        */
/* -------------------------------------------------------------------------- */

const localSettingsFile = join(homedir(), '.xsh', 'storages', 'stock_ticker.json')
const realSettings = JSON.parse(readFileSync(localSettingsFile, 'utf8')).tables.settings.settings
log('init', `真实本地配置：${realSettings.symbols.join('、')}`)

const first = await boot({ settings: { symbols: ['sh600519', 'hk00700'], pollSeconds: 1, enabled: true } })
const rpc = first.rpc
ok('两个插件装载完成，RPC 路由已注册')

// 1. 状态：云端句柄可用
const info = (await rpc('cloud')).value
if (info?.available !== true) fail(`云备份不可用：${info?.reason ?? info?.error}`)
ok(`云状态可用（防抖 ${info.debounceSeconds}s，本地 ${info.localSymbols} 只）`)

// 2. 手动备份
const backup1 = (await rpc('backup')).value
if (backup1?.ok !== true) fail(`手动备份失败：${JSON.stringify(backup1)}`)
ok(`手动备份成功：v${backup1.version} deduped=${backup1.deduped}`)

// 3. 同样内容再存一次 → 必须被去重（载荷里不能有时间戳）
const backup2 = (await rpc('backup')).value
if (backup2?.deduped !== true) {
  fail('同样内容第二次备份没有去重——载荷里混进了每次都变的字段，去重会永远失效')
}
ok('去重生效：同样内容没有产生新版本')

// 4. 版本列表
const list1 = (await rpc('cloudVersions')).value.versions ?? []
if (list1.length === 0) fail('云端版本列表为空')
ok(`云端版本数：${list1.length}（最新 v${list1[0].version}，${list1[0].savedAt}）`)

// 5. 预览最新版
const preview = (await rpc('cloudPreview', { version: list1[0].version })).value
if (preview?.ok !== true || preview.count !== 2) fail(`预览不对：${JSON.stringify(preview)}`)
ok(`预览 v${preview.version}：${preview.count} 只 ${preview.symbols.join('、')}`)

// 6. 改设置 → 防抖后自动备份
const saved = await rpc('save', { symbols: ['sh600519'], pollSeconds: 1, enabled: true })
if (saved?.ok !== true) fail(`保存失败：${JSON.stringify(saved)}`)
ok('已把列表改成 1 只（模拟用户删掉一只）')

const pending = (await rpc('cloud')).value
if (pending?.autoPending !== true) fail('保存后 pending 标记没亮——自动备份没排上')
ok('自动备份已排队（pending）')

await sleep(11_500) // 跨过 10s 防抖
const list2 = (await rpc('cloudVersions')).value.versions ?? []
if (list2.length <= list1.length) fail(`防抖后没有产生新版本（${list1.length} → ${list2.length}）`)
ok(`防抖后自动备份落地：${list1.length} → ${list2.length} 个版本`)

// 7. 还原到「2 只」的那个版本
const target = list1[0].version
const restored = (await rpc('restore', { version: target })).value
if (restored?.ok !== true) fail(`还原失败：${JSON.stringify(restored)}`)
if (restored.settings?.symbols?.length !== 2) fail(`还原后的列表不对：${JSON.stringify(restored.settings)}`)
ok(`还原成功：v${target} → ${restored.settings.symbols.join('、')}`)

// 8. 还原前必须先把本地现状另存
if (!restored.backupPath || !existsSync(restored.backupPath)) fail(`没有生成本地快照：${restored.backupPath}`)
const snapshot = JSON.parse(readFileSync(restored.backupPath, 'utf8'))
if (snapshot.settings.symbols.length !== 1) {
  fail(`本地快照内容不对（应是被覆盖前的 1 只）：${JSON.stringify(snapshot.settings)}`)
}
ok(`本地快照已生成且为被覆盖前的状态（${snapshot.settings.symbols.join('、')}）`)
console.log(`   快照：${restored.backupPath}`)

// 9. 空列表不自动备份（防误清空顶掉云端好数据）
if ((await rpc('save', { symbols: [], pollSeconds: 1, enabled: true }))?.ok !== true) fail('清空列表失败')
await sleep(11_500)
const list3 = (await rpc('cloudVersions')).value.versions ?? []
if (list3.length !== list2.length) {
  fail(`空列表被自动备份了（${list2.length} → ${list3.length}）——误清空会顶掉云端好数据`)
}
ok('空列表没有触发自动备份（防误清空顶掉云端数据）')

// 10. 手动备份空列表：允许（明确意图），但要提醒
const emptyBackup = (await rpc('backup')).value
if (emptyBackup?.ok !== true) fail(`手动备份空列表失败：${JSON.stringify(emptyBackup)}`)
if (!/空/.test(emptyBackup.note ?? '')) fail(`空备份没有给出提醒：${emptyBackup.note}`)
ok(`手动备份空列表被允许并提醒：${emptyBackup.note}`)

// 11. 还原那份空备份必须被拦下
const blocked = (await rpc('restore', { version: emptyBackup.version })).value
if (blocked?.ok !== false) fail(`空备份还原没有被拦下：${JSON.stringify(blocked)}`)
ok(`空备份还原被拦下：${blocked.message}`)

// 12. 收尾：清空云端历史，只留一份「当前真实的本地配置」
const store = first.services.get('cloud').for({}, { pluginKey: 'stock-ticker' })
try {
  await store.remove(plugin.CLOUD_FILE)
} catch (error) {
  log('cleanup', `remove 失败（继续）：${error?.message ?? error}`)
}
const finalSave = await rpc('save', realSettings)
if (finalSave?.ok !== true) fail('收尾恢复本地配置失败')
const finalBackup = (await rpc('backup')).value
if (finalBackup?.ok !== true) fail(`收尾备份失败：${JSON.stringify(finalBackup)}`)

// 13. 重启视角：新实例启动后不做任何操作，也应认出云端已有备份
const second = await boot({ settings: realSettings })
await sleep(2500) // 等 list() 回来
const secondInfo = (await second.rpc('cloud')).value
if (secondInfo?.last?.version === undefined || secondInfo.last.version === null) {
  fail(`重启后没认出云端已有备份（last=${JSON.stringify(secondInfo?.last)}）——设置页会误显示「云端暂无备份」`)
}
ok(`重启即认出云端备份：v${secondInfo.last.version} @ ${secondInfo.last.savedAt}`)

// 14. 版本内容与真实本地配置一致
const secondVersions = (await second.rpc('cloudVersions')).value.versions ?? []
if (secondVersions.length !== 1) fail(`收尾后云端版本数应为 1，实际 ${secondVersions.length}`)
const latestPreview = (await second.rpc('cloudPreview')).value
if (latestPreview?.count !== realSettings.symbols.length) {
  fail(`最新版本内容不对：期望 ${realSettings.symbols.length} 只，实际 ${latestPreview?.count}`)
}
ok(`最新云端版本 = 本地配置（${latestPreview.count} 只，共 ${secondVersions.length} 个版本）`)

console.log('\n=== 全部通过 ===')
process.exit(0)