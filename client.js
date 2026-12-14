/**
 * stock-ticker — 自选行情悬浮条（Client 半区，浏览器）
 *
 * - conversation.session.header.utilities：会话标题栏右上角的行情胶囊（排在宿主
 *   「后台任务」之后），喂给宿主布局跟其它控件同排，不再用固定像素猜位置；
 * - sidebar.panellist + main：左上角「自选行情」整页配置（管理股票、刷新间隔、开关）；
 * - 数据来自 Host 半区 RPC（同一浏览器认证栅栏），Client 每秒拉取快照，
 *   价格红涨绿跌（A股配色），页脚显示「更新于 Ns 前」每秒跳动。
 */

window.__ModuleLoader__.load({
  id: 'stock-ticker',
  factory(require) {
    // 诊断：client 半区加载失败时，renderer 只报 "failed"，原因不会外露。
    // console.error 会被宿主崩溃报告收录，用来定位究竟哪一步抛错。
    console.error('[stock-ticker] factory enter')
    const React = require('react')
    const h = React.createElement

    const NS = 'stock-ticker'
    const CHANNEL = '/api/stock-ticker'

    const zh = {
      'meta.title': '自选行情',
      'meta.description': '在 DSH 界面右上角实时显示自选股价格（红涨绿跌），盘中按秒刷新，支持在设置中管理股票列表。',
      'overlay.title': '自选行情',
      'overlay.collapse': '收起行情条',
      'overlay.expand': '展开行情条',
      'overlay.updatedAgo': '更新于 {n}s 前',
      'overlay.updating': '行情拉取中…',
      'overlay.never': '等待首次行情…',
      'overlay.manageHint': '在左上角「自选行情」里管理股票',
      'panel.sub': '自选股列表、刷新间隔与薪云备份；行情条显示在界面右上角。',
      'panel.close': '返回对话',
      'overlay.disabled': '行情显示已关闭',
      'overlay.offline': '行情服务未连接',
      'phase.open': '盘中',
      'phase.break': '午间休市',
      'phase.pre': '盘前',
      'phase.closed': '已收盘',
      'phase.holiday': '休市（节假日）',
      'settings.title': '自选股列表',
      'settings.inputPlaceholder': '输入代码回车添加：600519 / sh600519 / 00700 / AAPL',
      'settings.add': '添加',
      'settings.resolving': '校验中…',
      'settings.remove': '移除',
      'settings.empty': '暂无自选股，先添加一只吧',
      'settings.intervalLabel': '盘中刷新间隔',
      'settings.seconds': '秒',
      'settings.enabledLabel': '启用行情悬浮条',
      'settings.saved': '已保存并热生效',
      'settings.saveFailed': '保存失败',
      'settings.rpcMissing': '宿主未提供行情服务（插件可能未激活）',
      'settings.source.zhangle': '涨乐',
      'settings.source.tencent': '腾讯',
      // ---- 云备份（薪云 dsh-xrxs-cloud） ----
      'cloud.title': '云备份',
      'cloud.desc': '通过「薪云」把自选股存一份到云端：换电脑或重装后可以还原回来。',
      'cloud.badgeReady': '自动备份已开',
      'cloud.badgeOff': '不可用',
      'cloud.statusNever': '云端暂无备份',
      'cloud.statusLast': '上次备份 {time}',
      'cloud.statusVersion': '云端 {n} 个版本',
      'cloud.statusDeduped': '内容未变',
      'cloud.statusPending': '改动已记录，{s} 秒后自动备份',
      'cloud.autoHint': '改动后 {s} 秒自动备份，列表为空时不自动备份',
      'cloud.backup': '备份到云端',
      'cloud.backingUp': '备份中…',
      'cloud.restore': '从云端还原',
      'cloud.loading': '读取云端…',
      'cloud.noVersions': '云端还没有可还原的版本，先点「备份到云端」',
      'cloud.pickTitle': '选一个版本还原',
      'cloud.previewCount': '这份含 {n} 只：{symbols}',
      'cloud.previewEmpty': '这份是空的（还原会被拦下）',
      'cloud.confirmRestore': '确认还原',
      'cloud.restoring': '还原中…',
      'cloud.cancel': '取消',
      'cloud.restoreWarn': '还原会覆盖当前自选股；现有列表会先另存一份到本地，误操作可以找回。',
      'cloud.restoreDone': '已还原到 {time} 的版本',
      'cloud.restoreSaved': '原数据已另存',
      'cloud.unavailable': '云备份不可用',
    }
    const en = {
      'meta.title': 'Stock Ticker',
      'meta.description': 'Shows your watchlist prices live (red up, green down) at the top-right of DSH, refreshed per second during trading hours.',
      'overlay.title': 'Stock Ticker',
      'overlay.collapse': 'Collapse ticker',
      'overlay.expand': 'Expand ticker',
      'overlay.updatedAgo': 'updated {n}s ago',
      'overlay.updating': 'fetching quotes…',
      'overlay.never': 'waiting for first quote…',
      'overlay.manageHint': 'Manage stocks from the Stock Ticker entry at the top-left',
      'panel.sub': 'Watchlist, refresh interval and XinCloud backup. The ticker itself sits at the top-right.',
      'panel.close': 'Back to chat',
      'overlay.disabled': 'Ticker disabled',
      'overlay.offline': 'quote service unavailable',
      'phase.open': 'open',
      'phase.break': 'lunch break',
      'phase.pre': 'pre-market',
      'phase.closed': 'closed',
      'phase.holiday': 'closed (holiday)',
      'settings.title': 'Watchlist',
      'settings.inputPlaceholder': 'Add by code: 600519 / sh600519 / 00700 / AAPL',
      'settings.add': 'Add',
      'settings.resolving': 'validating…',
      'settings.remove': 'remove',
      'settings.empty': 'No stocks yet — add one above',
      'settings.intervalLabel': 'Live refresh interval',
      'settings.seconds': 's',
      'settings.enabledLabel': 'Enable ticker overlay',
      'settings.saved': 'Saved & applied',
      'settings.saveFailed': 'Save failed',
      'settings.rpcMissing': 'Quote service unavailable (plugin inactive?)',
      'settings.source.zhangle': 'ZL',
      'settings.source.tencent': 'TX',
      'cloud.title': 'Cloud backup',
      'cloud.desc': 'Backs up your watchlist to the cloud via 薪云 — restore it after switching machines or reinstalling.',
      'cloud.badgeReady': 'auto backup on',
      'cloud.badgeOff': 'unavailable',
      'cloud.statusNever': 'no cloud backup yet',
      'cloud.statusLast': 'last backup {time}',
      'cloud.statusVersion': '{n} versions in cloud',
      'cloud.statusDeduped': 'no change',
      'cloud.statusPending': 'change queued — backups in {s}s',
      'cloud.autoHint': 'backups {s}s after a change; empty lists are skipped',
      'cloud.backup': 'Back up to cloud',
      'cloud.backingUp': 'backing up…',
      'cloud.restore': 'Restore from cloud',
      'cloud.loading': 'loading cloud…',
      'cloud.noVersions': 'No restorable version yet — back up first',
      'cloud.pickTitle': 'Pick a version to restore',
      'cloud.previewCount': 'this one has {n}: {symbols}',
      'cloud.previewEmpty': 'this one is empty (restore blocked)',
      'cloud.confirmRestore': 'Restore',
      'cloud.restoring': 'restoring…',
      'cloud.cancel': 'Cancel',
      'cloud.restoreWarn': 'Restoring overwrites the current watchlist; the current list is saved locally first.',
      'cloud.restoreDone': 'Restored the version from {time}',
      'cloud.restoreSaved': 'previous data saved to',
      'cloud.unavailable': 'Cloud backup unavailable',
    }

    // ---- RPC（与 dsh-client-connection 的信封一致） ----
    async function rpc(endpoint, payload) {
      const res = await fetch(CHANNEL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ method: endpoint, payload: payload ?? null }),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json()
      // Host 的精确 Fetch 路由直接返回 { ok, value }；
      // dsh 原生 RPC 通道则包一层 { result: { ok, value } }。两种都认。
      const result = data?.result ?? data
      if (!result) throw new Error('RPC envelope missing result')
      if (!result.ok) throw new Error(result.error?.message ?? 'RPC failed')
      return result.value
    }

    // ---- 红涨绿跌（A股配色，明暗两套） ----
    const STYLE = `
.stk-up { color: #c53030; }
.stk-down { color: #047857; }
.stk-flat { color: var(--dsw-alias-label-secondary); }
body[data-ds-dark-theme] .stk-up { color: #f87171; }
body[data-ds-dark-theme] .stk-down { color: #34d399; }
/* 胶囊是会话标题栏里的一枚成员，尺寸/配色跟着宿主的按钮行走（26px 高、8px 圆角、
   透明底 + hover 浅底），不再自带浮层背景，避免和「后台任务」那块在视觉上打架。 */
.stk-seat { display: flex; align-items: center; font-size: 12px;
  font-family: inherit; user-select: none;
  /* macOS 桌面端顶部标题栏是窗口拖拽区（data-window-drag）。Electron 的
     app-region 按几何判定、不看堆叠：胶囊落在拖拽区内必须显式 no-drag，
     否则点击被系统当成拖窗口，onClick 永远不触发（与宿主 leadingSeat 同款做法）。 */
  -webkit-app-region: no-drag; }
.stk-pill { display: flex; align-items: center; gap: 6px; box-sizing: border-box;
  height: 26px; padding: 0 9px; border-radius: 8px;
  background: transparent; border: 1px solid transparent;
  color: var(--dsw-alias-label-primary);
  cursor: pointer; line-height: 1.2; }
.stk-pill:hover { background: var(--dsw-alias-bg-layer-2); border-color: var(--dsw-alias-border-l1); }
.stk-dot { width: 7px; height: 7px; border-radius: 999px; background: var(--dsw-alias-state-idle-primary); }
.stk-dot.live { background: var(--dsw-alias-state-success-primary); animation: stk-pulse 2s ease-in-out infinite; }
@keyframes stk-pulse { 0%,100% { opacity: 1; } 50% { opacity: .45; } }
.stk-panel { position: fixed; z-index: 400; width: 330px; max-width: calc(100vw - 16px);
  border-radius: 12px; overflow: hidden;
  background: rgba(255,255,255,.86);
  -webkit-backdrop-filter: blur(18px) saturate(180%);
  backdrop-filter: blur(18px) saturate(180%);
  border: 1px solid rgba(255,255,255,.6);
  box-shadow: 0 12px 36px rgba(0,0,0,.16); }
body[data-ds-dark-theme] .stk-panel {
  background: rgba(30,30,34,.86);
  border-color: rgba(255,255,255,.10);
  box-shadow: 0 14px 40px rgba(0,0,0,.5);
}
body[data-ds-dark-theme] .stk-row:hover { background: rgba(255,255,255,.055); }
body[data-ds-dark-theme] .stk-head,
body[data-ds-dark-theme] .stk-foot { border-color: rgba(255,255,255,.08); }
.stk-head { display: flex; align-items: center; gap: 8px; padding: 9px 12px;
  border-bottom: 1px solid var(--dsw-alias-border-l1); }
.stk-head-title { font-weight: 600; color: var(--dsw-alias-label-primary); font-size: 12.5px; }
.stk-phase { padding: 1px 8px; border-radius: 999px; font-size: 11px;
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
.stk-close { margin-left: auto; border: none; background: transparent; cursor: pointer;
  color: var(--dsw-alias-label-secondary); font-size: 14px; padding: 2px 6px; border-radius: 6px; }
.stk-close:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); }
.stk-rows { max-height: 300px; overflow-y: auto; }
.stk-row { display: flex; align-items: baseline; gap: 8px; padding: 7px 12px; }
.stk-row:hover { background: var(--dsw-alias-bg-layer-1); }
.stk-name { color: var(--dsw-alias-label-primary); font-size: 12.5px; max-width: 110px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.stk-code { color: var(--dsw-alias-label-secondary); font-size: 10.5px; }
.stk-price { margin-left: auto; font-variant-numeric: tabular-nums; font-weight: 600; font-size: 12.5px; }
.stk-pct { min-width: 56px; text-align: right; font-variant-numeric: tabular-nums; font-size: 11.5px; }
.stk-foot { padding: 6px 12px 8px; border-top: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-secondary); font-size: 10.5px; line-height: 1.5; }
.stk-err { color: var(--dsw-alias-state-warn-primary); }
.stk-hint { color: var(--dsw-alias-label-secondary); font-size: 10.5px; padding: 6px 12px 9px; }
.stk-page { display: flex; flex-direction: column; gap: 14px; color: var(--dsw-alias-label-primary); font-size: 13px; }
.stk-addrow { display: flex; gap: 8px; }
.stk-input { flex: 1; padding: 7px 10px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-size: 12.5px; }
.stk-input:focus { outline: none; border-color: var(--dsw-alias-brand-primary); }
.stk-btn { padding: 7px 14px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); cursor: pointer; font-size: 12.5px; }
.stk-btn:hover { border-color: var(--dsw-alias-border-l2); }
.stk-btn[disabled] { opacity: .55; cursor: default; }
.stk-list { display: flex; flex-direction: column; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; overflow: hidden; }
.stk-item { display: flex; align-items: center; gap: 8px; padding: 8px 12px; }
.stk-item + .stk-item { border-top: 1px solid var(--dsw-alias-border-l1); }
.stk-badge { font-size: 10px; padding: 1px 6px; border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
.stk-del { margin-left: auto; border: none; background: transparent; cursor: pointer;
  color: var(--dsw-alias-label-secondary); font-size: 13px; padding: 2px 8px; border-radius: 6px; }
.stk-del:hover { color: var(--dsw-alias-state-error-primary); }
.stk-setting-line { display: flex; align-items: center; gap: 10px; }
.stk-switch { position: relative; width: 34px; height: 20px; border-radius: 999px; border: none; cursor: pointer;
  background: var(--dsw-alias-border-l2); transition: background .15s; padding: 0; }
.stk-switch[aria-checked="true"] { background: var(--dsw-alias-brand-primary); }
.stk-switch::after { content: ''; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px;
  border-radius: 999px; background: var(--dsw-alias-bg-base); transition: left .15s; }
.stk-switch[aria-checked="true"]::after { left: 16px; }
.stk-note { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.stk-note-err { color: var(--dsw-alias-state-error-primary); font-size: 12px; }
/* ---- 云备份 ---- */
.stk-cloud { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1); }
.stk-cloud-head { display: flex; align-items: center; gap: 8px; }
.stk-cloud-title { font-weight: 600; font-size: 12.5px; color: var(--dsw-alias-label-primary); }
.stk-cloud-badge { margin-left: auto; font-size: 10.5px; padding: 1px 8px; border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
.stk-cloud-badge.off { color: var(--dsw-alias-state-warn-primary); }
.stk-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.stk-vers { display: flex; flex-direction: column; border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px; overflow: hidden; background: var(--dsw-alias-bg-base); }
.stk-ver { display: flex; align-items: center; gap: 10px; padding: 6px 10px; cursor: pointer; font-size: 12px; }
.stk-ver + .stk-ver { border-top: 1px solid var(--dsw-alias-border-l1); }
.stk-ver:hover { background: var(--dsw-alias-bg-layer-1); }
.stk-ver[data-active="true"] { background: var(--dsw-alias-bg-layer-2); }
.stk-ver-v { font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-secondary); min-width: 32px; }
.stk-ver-time { color: var(--dsw-alias-label-primary); }
.stk-ver-size { margin-left: auto; color: var(--dsw-alias-label-secondary); font-size: 11px; }
.stk-preview { font-size: 11.5px; line-height: 1.6; color: var(--dsw-alias-label-secondary);
  word-break: break-all; }
.stk-preview-empty { color: var(--dsw-alias-state-warn-primary); }
`

    function colorClass(pct) {
      if (pct === null || pct === undefined || Number.isNaN(pct)) return 'stk-flat'
      if (pct > 0) return 'stk-up'
      if (pct < 0) return 'stk-down'
      return 'stk-flat'
    }

    function formatPct(pct) {
      if (pct === null || pct === undefined || Number.isNaN(pct)) return '—'
      const sign = pct > 0 ? '+' : ''
      return `${sign}${pct.toFixed(2)}%`
    }

    function formatPrice(price) {
      if (price === null || price === undefined || Number.isNaN(price)) return '—'
      return price.toFixed(2)
    }

    /** 备份时间：云端给的是 ISO 串或毫秒时间戳，两种都认；解析不出来就原样显示。 */
    function formatTime(value) {
      if (value === null || value === undefined || value === '') return '—'
      const date = typeof value === 'number' ? new Date(value) : new Date(String(value))
      if (Number.isNaN(date.getTime())) return String(value)
      const pad = n => String(n).padStart(2, '0')
      const md = `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
      const hm = `${pad(date.getHours())}:${pad(date.getMinutes())}`
      return date.getFullYear() === new Date().getFullYear()
        ? `${md} ${hm}`
        : `${date.getFullYear()}-${md} ${hm}`
    }

    function formatSize(bytes) {
      const size = Number(bytes)
      if (!Number.isFinite(size) || size <= 0) return ''
      if (size < 1024) return `${size} B`
      if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
      return `${(size / 1024 / 1024).toFixed(1)} MB`
    }

    /** 每秒拉一次快照（引擎侧内存直读，开销可忽略）。 */
    function useSnapshot() {
      const [snapshot, setSnapshot] = React.useState(null)
      const [error, setError] = React.useState(null)
      React.useEffect(() => {
        let alive = true
        let timer = null
        const loop = async () => {
          try {
            const value = await rpc('snapshot')
            if (!alive) return
            setSnapshot(value)
            setError(null)
          } catch (err) {
            if (!alive) return
            setError(err?.message ?? String(err))
          } finally {
            if (alive) timer = setTimeout(loop, 1000)
          }
        }
        loop()
        return () => {
          alive = false
          if (timer) clearTimeout(timer)
        }
      }, [])
      return { snapshot, error }
    }

    function TickerRow({ quote }) {
      const cls = colorClass(quote.changePct)
      return h('div', { className: 'stk-row' },
        h('span', { className: 'stk-name', title: `${quote.name} ${quote.code}` }, quote.name),
        h('span', { className: 'stk-code' }, quote.code),
        h('span', { className: `stk-price ${cls}` }, formatPrice(quote.price)),
        h('span', { className: `stk-pct ${cls}` }, formatPct(quote.changePct)),
      )
    }

    /**
     * 会话标题栏右上角的行情胶囊。
     *
     * 位置交给宿主布局：注册进 conversation.session.header.utilities 后，胶囊会和
     * 「后台任务」、会话「⋯」同排自动排开。以前是 shell.overlay + right:176px 的
     * 固定悬浮层，新版 DSH 在头部右侧加了「后台任务」胶囊后就被压住/重叠了。
     */
    function TickerSeat({ t }) {
      const { snapshot, error } = useSnapshot()
      const [expanded, setExpanded] = React.useState(false)
      const [anchor, setAnchor] = React.useState(null)
      const seatRef = React.useRef(null)

      // 展开面板用 fixed 定位挂在胶囊正下方、右边缘对齐；头部高度随宿主变化，
      // 所以每次展开/窗口变化都重新量一次，不写死 top。
      const place = React.useCallback(() => {
        const el = seatRef.current
        if (!el || typeof window === 'undefined') return
        const rect = el.getBoundingClientRect()
        setAnchor({
          top: Math.round(rect.bottom + 6),
          right: Math.max(8, Math.round(window.innerWidth - rect.right)),
        })
      }, [])

      React.useEffect(() => {
        if (!expanded) return undefined
        place()
        if (typeof window === 'undefined') return undefined
        window.addEventListener('resize', place)
        window.addEventListener('scroll', place, true)
        return () => {
          window.removeEventListener('resize', place)
          window.removeEventListener('scroll', place, true)
        }
      }, [expanded, place])

      const quotes = snapshot?.quotes ?? []
      const live = snapshot?.live === true
      const phaseLabel = snapshot ? t(`phase.${snapshot.phase}`) : ''
      const agoSec = snapshot?.snapshotAt ? Math.max(0, Math.round((Date.now() - snapshot.snapshotAt) / 1000)) : null
      const head = quotes.find(quote => !quote.missing) ?? quotes[0]

      return h('div', { className: 'stk-seat', ref: seatRef },
        h('style', null, STYLE),
        !expanded
        && h('div', {
          className: 'stk-pill',
          role: 'button',
          title: t('overlay.expand'),
          onClick: () => setExpanded(true),
        },
          h('span', { className: `stk-dot${live ? ' live' : ''}` }),
          head
            ? h(React.Fragment, null,
                h('span', { className: 'stk-name', style: { maxWidth: 72 } }, head.name),
                h('span', { className: `stk-price ${colorClass(head.changePct)}` }, formatPrice(head.price)),
                h('span', { className: `stk-pct ${colorClass(head.changePct)}`, style: { minWidth: 48 } }, formatPct(head.changePct)),
                quotes.length > 1 && h('span', { className: 'stk-code' }, `+${quotes.length - 1}`),
              )
            : h('span', { className: 'stk-name' }, t('overlay.title')),
        ),
        expanded && h('div', {
          className: 'stk-panel',
          style: anchor ?? { top: 48, right: 16 },
        },
          h('div', { className: 'stk-head' },
            h('span', { className: `stk-dot${live ? ' live' : ''}` }),
            h('span', { className: 'stk-head-title' }, t('overlay.title')),
            snapshot && h('span', { className: 'stk-phase' }, phaseLabel),
            h('button', { className: 'stk-close', title: t('overlay.collapse'), onClick: () => setExpanded(false) }, '✕'),
          ),
          h('div', { className: 'stk-rows' },
            quotes.length === 0
              ? h('div', { className: 'stk-row' }, h('span', { className: 'stk-code' }, error ? t('overlay.offline') : t('overlay.never')))
              : quotes.map(quote => h(TickerRow, { key: quote.code, quote })),
          ),
          h('div', { className: 'stk-foot' },
            snapshot?.enabled === false && h('div', null, t('overlay.disabled')),
            h('div', null,
              snapshot?.fetching
                ? t('overlay.updating')
                : agoSec !== null
                  ? `${t('overlay.updatedAgo').replace('{n}', String(agoSec))} · ${snapshot?.pollSeconds ?? '—'}s`
                  : t('overlay.never'),
            ),
            snapshot?.lastError && h('div', { className: 'stk-err' }, snapshot.lastError),
            !snapshot && error && h('div', { className: 'stk-err' }, error),
          ),
          h('div', { className: 'stk-hint' }, t('overlay.manageHint')),
        ),
      )
    }

    function SettingsPage({ t }) {
      const [settings, setSettings] = React.useState(null)
      const [snapshot, setSnapshot] = React.useState(null)
      const [input, setInput] = React.useState('')
      const [resolving, setResolving] = React.useState(false)
      const [note, setNote] = React.useState(null)
      const [saveError, setSaveError] = React.useState(null)
      // ---- 云备份（薪云）。host 侧一句 cloud 状态是内存直读，不联网，可低成本轮询 ----
      const [cloud, setCloud] = React.useState(null)
      const [cloudBusy, setCloudBusy] = React.useState(null) // 'backup' | 'versions' | 'restore'
      const [cloudNote, setCloudNote] = React.useState(null)
      const [cloudError, setCloudError] = React.useState(null)
      const [restoreOpen, setRestoreOpen] = React.useState(false)
      const [versions, setVersions] = React.useState(null) // null = 还没拉过
      const [pickedVersion, setPickedVersion] = React.useState(null)
      const [pickedPreview, setPickedPreview] = React.useState(null)

      React.useEffect(() => {
        let alive = true
        rpc('settings').then(value => { if (alive) setSettings(value.settings) }).catch(() => {})
        void rpc('cloud').then(value => { if (alive) setCloud(value) }).catch(() => {})
        const timer = setInterval(() => {
          rpc('snapshot').then(value => { if (alive) setSnapshot(value) }).catch(() => {})
          // 云端状态跟着快照一起刷新：自动备份落地后（防抖 10s）不用手动刷新就能看到。
          rpc('cloud').then(value => { if (alive) setCloud(value) }).catch(() => {})
        }, 3000)
        return () => { alive = false; clearInterval(timer) }
      }, [])

      async function save(next) {
        setSaveError(null)
        try {
          const result = await rpc('save', next)
          setSettings(result.settings)
          setNote(result.persisted ? t('settings.saved') : result.note ?? t('settings.saved'))
        } catch (error) {
          setSaveError(`${t('settings.saveFailed')}: ${error?.message ?? error}`)
        }
      }

      async function addSymbol() {
        const input0 = input.trim()
        if (!input0 || resolving) return
        setResolving(true)
        setNote(null)
        setSaveError(null)
        try {
          const resolved = await rpc('resolve', { input: input0 })
          if (!resolved?.ok) {
            setSaveError(resolved?.reason ?? t('settings.saveFailed'))
            return
          }
          const symbols = [...(settings?.symbols ?? [])]
          if (!symbols.includes(resolved.code)) symbols.push(resolved.code)
          setInput('')
          await save({ symbols, pollSeconds: settings.pollSeconds, enabled: settings.enabled })
        } catch (error) {
          setSaveError(error?.message ?? String(error))
        } finally {
          setResolving(false)
        }
      }

      function removeSymbol(code) {
        const symbols = (settings?.symbols ?? []).filter(item => item !== code)
        void save({ symbols, pollSeconds: settings.pollSeconds, enabled: settings.enabled })
      }

      // ---- 云备份动作 ----

      const refreshCloud = async () => {
        try {
          const info = await rpc('cloud')
          setCloud(info)
          return info
        } catch {
          return null
        }
      }

      const cloudAvailable = cloud?.available === true

      async function loadVersions() {
        setVersions(null)
        setCloudError(null)
        try {
          const result = await rpc('cloudVersions')
          if (!result?.ok) {
            setVersions([])
            setCloudError(`${t('cloud.unavailable')}：${result?.message ?? ''}`)
            return []
          }
          const list = result.versions ?? []
          setVersions(list)
          // 默认选中最新版并预览——还原前一定要让用户看清「这份里有什么」。
          const latest = list.length > 0 ? list[0].version : null
          setPickedVersion(latest)
          if (latest !== null) void pickVersion(latest)
          return list
        } catch (error) {
          setVersions([])
          setCloudError(error?.message ?? String(error))
          return []
        }
      }

      async function pickVersion(version) {
        setPickedVersion(version)
        setPickedPreview(null)
        try {
          const result = await rpc('cloudPreview', { version })
          setPickedPreview(result)
        } catch (error) {
          setPickedPreview({ ok: false, message: error?.message ?? String(error) })
        }
      }

      async function doBackup() {
        if (cloudBusy) return
        setCloudBusy('backup')
        setCloudNote(null)
        setCloudError(null)
        try {
          const result = await rpc('backup')
          if (!result?.ok) {
            setCloudError(`${t('cloud.unavailable')}：${result?.message ?? ''}`)
            return
          }
          setCloudNote(result.note ?? null)
          if (restoreOpen) await loadVersions()
        } catch (error) {
          setCloudError(error?.message ?? String(error))
        } finally {
          setCloudBusy(null)
          void refreshCloud()
        }
      }

      function toggleRestore() {
        if (restoreOpen) {
          setRestoreOpen(false)
          setVersions(null)
          setPickedPreview(null)
          return
        }
        setRestoreOpen(true)
        setCloudNote(null)
        setCloudBusy('versions')
        void loadVersions().finally(() => setCloudBusy(null))
      }

      async function doRestore() {
        if (cloudBusy || pickedVersion === null) return
        setCloudBusy('restore')
        setCloudNote(null)
        setCloudError(null)
        try {
          const result = await rpc('restore', { version: pickedVersion })
          if (!result?.ok) {
            setCloudError(`${t('cloud.unavailable')}：${result?.message ?? ''}`)
            return
          }
          if (result.settings) setSettings(result.settings)
          const done = t('cloud.restoreDone').replace('{time}', formatTime(result.savedAt))
          setCloudNote(result.backupPath ? `${done} · ${t('cloud.restoreSaved')} ${result.backupPath}` : done)
          setRestoreOpen(false)
          setVersions(null)
          setPickedPreview(null)
        } catch (error) {
          setCloudError(error?.message ?? String(error))
        } finally {
          setCloudBusy(null)
          void refreshCloud()
        }
      }

      function cloudStatusLine() {
        if (!cloud) return h('span', { className: 'stk-note' }, t('cloud.loading'))
        if (!cloudAvailable) {
          return h('span', { className: 'stk-note-err' },
            `${t('cloud.unavailable')}：${cloud.reason ?? cloud.error ?? ''}`)
        }
        const parts = []
        if (cloud.last?.savedAt) {
          parts.push(t('cloud.statusLast').replace('{time}', formatTime(cloud.last.savedAt)))
          if (cloud.last.deduped) parts.push(t('cloud.statusDeduped'))
        } else if (cloud.last?.version) {
          parts.push(`v${cloud.last.version}`)
        } else {
          parts.push(t('cloud.statusNever'))
        }
        if (Array.isArray(versions) && versions.length > 0) {
          parts.push(t('cloud.statusVersion').replace('{n}', String(versions.length)))
        }
        if (cloud.autoPending) {
          parts.push(t('cloud.statusPending').replace('{s}', String(cloud.debounceSeconds ?? 10)))
        }
        return h('span', { className: 'stk-note' }, parts.join(' · '))
      }

      function restorePanel() {
        const nodes = [
          h('span', { className: 'stk-note', key: 'pick' }, t('cloud.pickTitle')),
          h('span', { className: 'stk-note', key: 'warn' }, t('cloud.restoreWarn')),
        ]
        if (cloudBusy === 'versions' || versions === null) {
          nodes.push(h('span', { className: 'stk-note', key: 'loading' }, t('cloud.loading')))
          return h(React.Fragment, null, ...nodes)
        }
        if (versions.length === 0) {
          nodes.push(h('span', { className: 'stk-note', key: 'none' }, t('cloud.noVersions')))
          return h(React.Fragment, null, ...nodes)
        }
        nodes.push(h('div', { className: 'stk-vers', key: 'list' }, versions.map(entry => h('div', {
          className: 'stk-ver',
          key: String(entry.version),
          'data-active': pickedVersion === entry.version ? 'true' : 'false',
          onClick: () => void pickVersion(entry.version),
        },
          h('span', { className: 'stk-ver-v' }, `v${entry.version}`),
          h('span', { className: 'stk-ver-time' }, formatTime(entry.savedAt)),
          h('span', { className: 'stk-ver-size' }, formatSize(entry.size)),
        ))))
        if (pickedPreview) {
          nodes.push(pickedPreview.ok
            ? h('span', { className: 'stk-preview', key: 'preview' },
                t('cloud.previewCount')
                  .replace('{n}', String(pickedPreview.count))
                  .replace('{symbols}', pickedPreview.symbols.join('、') || '—'))
            : h('span', { className: 'stk-preview stk-preview-empty', key: 'preview-err' },
                pickedPreview.message ?? t('cloud.unavailable')))
        }
        const blocked = pickedPreview?.ok !== true || (pickedPreview?.count ?? 0) === 0
        nodes.push(h('div', { className: 'stk-actions', key: 'actions' },
          h('button', {
            className: 'stk-btn',
            disabled: cloudBusy === 'restore' || blocked,
            onClick: () => void doRestore(),
          }, cloudBusy === 'restore' ? t('cloud.restoring') : t('cloud.confirmRestore')),
          h('button', { className: 'stk-btn', onClick: toggleRestore }, t('cloud.cancel')),
        ))
        return h(React.Fragment, null, ...nodes)
      }

      const knownNames = new Map((snapshot?.quotes ?? []).map(quote => [quote.code, quote.name]))

      if (!settings) {
        return h('div', { className: 'stk-page' }, h('span', { className: 'stk-note' }, t('settings.rpcMissing')))
      }

      return h('div', { className: 'stk-page' },
        h('style', null, STYLE),
        // 添加行
        h('div', { className: 'stk-addrow' },
          h('input', {
            className: 'stk-input',
            placeholder: t('settings.inputPlaceholder'),
            value: input,
            onChange: event => setInput(event.target.value),
            onKeyDown: event => { if (event.key === 'Enter') void addSymbol() },
          }),
          h('button', { className: 'stk-btn', disabled: resolving || !input.trim(), onClick: () => void addSymbol() },
            resolving ? t('settings.resolving') : t('settings.add')),
        ),
        // 列表
        settings.symbols.length === 0
          ? h('span', { className: 'stk-note' }, t('settings.empty'))
          : h('div', { className: 'stk-list' },
              settings.symbols.map(code => h('div', { className: 'stk-item', key: code },
                h('span', null, knownNames.get(code) ?? code),
                h('span', { className: 'stk-code' }, code),
                h('span', { className: 'stk-badge' }, snapshot?.quotes?.find(quote => quote.code === code)?.source === 'tencent' ? t('settings.source.tencent') : t('settings.source.zhangle')),
                h('button', { className: 'stk-del', title: t('settings.remove'), onClick: () => removeSymbol(code) }, '✕'),
              )),
            ),
        // 间隔
        h('div', { className: 'stk-setting-line' },
          h('label', null, t('settings.intervalLabel')),
          h('select', {
            value: String(settings.pollSeconds),
            onChange: event => void save({ ...settings, pollSeconds: Number(event.target.value) }),
            style: { padding: '5px 8px', borderRadius: 8, border: '1px solid var(--dsw-alias-border-l1)', background: 'var(--dsw-alias-bg-base)', color: 'var(--dsw-alias-label-primary)' },
          },
            [1, 2, 3, 5, 10, 15, 30, 60].map(seconds => h('option', { key: seconds, value: String(seconds) }, `${seconds} ${t('settings.seconds')}`)),
          ),
        ),
        // 开关
        h('div', { className: 'stk-setting-line' },
          h('label', null, t('settings.enabledLabel')),
          h('button', {
            className: 'stk-switch',
            role: 'switch',
            'aria-checked': settings.enabled ? 'true' : 'false',
            onClick: () => void save({ ...settings, enabled: !settings.enabled }),
          }),
        ),
        // 云备份（薪云）：备份 / 还原就放在「设置股票」这一屏，不用去别处找
        h('div', { className: 'stk-cloud' },
          h('div', { className: 'stk-cloud-head' },
            h('span', { className: 'stk-cloud-title' }, t('cloud.title')),
            h('span', { className: `stk-cloud-badge${cloudAvailable ? '' : ' off'}` },
              cloudAvailable ? t('cloud.badgeReady') : t('cloud.badgeOff')),
          ),
          h('span', { className: 'stk-note' }, t('cloud.desc')),
          cloudStatusLine(),
          h('div', { className: 'stk-actions' },
            h('button', {
              className: 'stk-btn',
              disabled: !cloudAvailable || cloudBusy !== null,
              onClick: () => void doBackup(),
            }, cloudBusy === 'backup' ? t('cloud.backingUp') : t('cloud.backup')),
            h('button', {
              className: 'stk-btn',
              disabled: !cloudAvailable || cloudBusy === 'restore',
              onClick: toggleRestore,
            }, restoreOpen ? t('cloud.cancel') : t('cloud.restore')),
          ),
          h('span', { className: 'stk-note' },
            t('cloud.autoHint').replace('{s}', String(cloud?.debounceSeconds ?? 10))),
          restoreOpen && restorePanel(),
          cloudNote && h('span', { className: 'stk-note' }, cloudNote),
          cloudError && h('span', { className: 'stk-note-err' }, cloudError),
        ),
        // 快照状态
        snapshot && h('span', { className: 'stk-note' },
          `${snapshot.phaseLabel} · ${snapshot.quotes.length} 只 · ${snapshot.live ? `${snapshot.pollSeconds}s` : '—'}`,
        ),
        note && h('span', { className: 'stk-note' }, note),
        saveError && h('span', { className: 'stk-note-err' }, saveError),
      )
    }

    function makeTranslator(ctx) {
      try {
        if (ctx.locale?.register && ctx.locale?.bind) {
          const disposeRegister = ctx.locale.register(NS, { zh, en })
          const bound = ctx.locale.bind(NS)
          const t = key => {
            const translated = bound(key)
            return typeof translated === 'string' && translated.length > 0 ? translated : (zh[key] ?? key)
          }
          return { t, disposeRegister }
        }
      } catch { /* fall through */ }
      const fallback = key => zh[key] ?? key
      return { t: fallback, disposeRegister: null }
    }

    /* ------------------------------------------------------------------ *
     * 左上角入口：配置页挂在侧栏顶部（sidebar.panellist + main）
     *
     * 不再占用「插件」详情页的 plugins.bundle.config / plugins.row.config。
     * `sidebar.panellist` 出一行图标，点一下把主区切成同一 id 的 `main` 面板；
     * 图标只画字形，文字 / 宽度 / 悬停 / 选中态 / tooltip 全由 shell 按 label
     * 渲染。Esc 或「返回对话」把主区切回会话。
     * ------------------------------------------------------------------ */
    const PANEL_ID = 'stock-ticker'

    function PanelGlyph(props) {
      const size = props && typeof props.size === 'number' ? props.size : 18
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.8,
        strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': 'true', focusable: 'false',
      },
        h('path', { d: 'M3 20h18' }),
        h('path', { d: 'M4 15.5 9 10l3.5 3.5L20 6' }),
        h('path', { d: 'M16 6h4v4' }),
      )
    }

    const PANEL_STYLE = `
      .stk-nav { box-sizing: border-box; height: 100%; min-height: 0; display: flex; flex-direction: column;
        background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); }
      .stk-nav-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px;
        padding: calc(18px + var(--dsh-frame-top-clearance, 0px)) clamp(20px, 4vw, 48px) 14px;
        border-bottom: 1px solid var(--dsw-alias-border-l3); }
      .stk-nav-title { margin: 0; font-size: 15px; font-weight: 600; }
      .stk-nav-sub { margin: 4px 0 0; font-size: 12px; color: var(--dsw-alias-label-secondary); }
      .stk-nav-close { flex: none; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px;
        background: transparent; color: var(--dsw-alias-label-secondary); padding: 5px 12px;
        font-size: 12px; cursor: pointer; }
      .stk-nav-close:hover { color: var(--dsw-alias-label-primary); }
      .stk-nav-body { flex: 1 1 auto; min-height: 0; overflow: auto;
        padding: 18px clamp(20px, 4vw, 48px) 40px; }
    `

    function PanelPage({ t, onClose }) {
      React.useEffect(() => {
        const onKeyDown = (event) => {
          if (event.key !== 'Escape') return
          event.stopPropagation()
          onClose()
        }
        document.addEventListener('keydown', onKeyDown, true)
        return () => document.removeEventListener('keydown', onKeyDown, true)
      }, [onClose])

      return h('section', { className: 'stk-nav', 'aria-label': t('meta.title') },
        h('style', null, PANEL_STYLE),
        h('header', { className: 'stk-nav-head' },
          h('div', null,
            h('h2', { className: 'stk-nav-title' }, t('meta.title')),
            h('p', { className: 'stk-nav-sub' }, t('panel.sub')),
          ),
          h('button', { className: 'stk-nav-close', type: 'button', onClick: onClose }, t('panel.close')),
        ),
        h('div', { className: 'stk-nav-body' }, h(SettingsPage, { t })),
      )
    }

    return {
      // Client 侧与 Host 一样有 inject 门控：不声明就直接访问 ctx.slots / ctx.locale
      // 会抛 "cannot get property ... without inject"，导致 client entry 变 failed，
      // 宿主 renderer 的 boot 检查随之失败（整个 App 起不来）。
      inject: ['slots', 'locale', 'layout'],
      apply(ctx) {
        console.error('[stock-ticker] apply enter | slots=', typeof ctx.slots, 'locale=', typeof ctx.locale)
        try {
          const { t, disposeRegister } = makeTranslator(ctx)
          console.error('[stock-ticker] translator ready, dispose=', typeof disposeRegister)
          if (disposeRegister) ctx.effect(() => disposeRegister, 'stock-ticker: locale')

          // 会话标题栏的右侧工具位：和「后台任务」同一个 flex 行，order 0 排在宿主
          // 自带的两项之后、会话「⋯」之前，位置由宿主分配，不会再和谁叠在一起。
          ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register(
            { name: 'conversation.session.header.utilities', id: 'stock-ticker', order: 0, label: () => t('meta.title') },
            () => h(TickerSeat, { t }),
          ))
          console.error('[stock-ticker] header seat registered')
          // 配置页放到 DSH 左上角：side.panellist 出图标，main 出整页。
          const layout = ctx.get('layout')
          const closePanel = () => {
            try { layout?.selectPanel(null) } catch { /* 主区已不在面板上 */ }
          }
          try {
            ctx.slots.inject('sidebar.panellist', () => ctx.slots.register(
              { name: 'sidebar.panellist', id: PANEL_ID, order: -80, label: () => t('meta.title') },
              PanelGlyph,
            ))
            ctx.slots.inject('main', () => ctx.slots.register(
              { name: 'main', key: PANEL_ID, label: () => t('meta.title') },
              () => h(PanelPage, { t, onClose: closePanel }),
            ))
            console.error('[stock-ticker] sidebar panel registered')
          } catch (error) {
            // 注册失败只丢入口，不能让整个 renderer 的 boot 检查跟着失败。
            console.error('[stock-ticker] 左上角入口注册失败:', error)
          }
        } catch (error) {
          console.error('[stock-ticker] APPLY THREW: ' + String(error && error.stack ? error.stack : error))
          throw error
        }
      },
    }
  },
})
