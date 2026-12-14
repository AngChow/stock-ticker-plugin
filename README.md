# DSH Stock Ticker

在 DSH 会话标题栏右上角常驻显示 A 股自选行情的插件：红涨绿跌、盘中按秒刷新、深浅色自适应。

> 收起时是一枚胶囊（股票名 + 现价 + 涨跌幅），点开是完整自选列表。

## 界面

**收起态** —— 右上角一枚胶囊，股票名 + 现价 + 涨跌幅：

![右上角收起态胶囊](docs/images/capsule.jpg)

**展开** —— 点开是完整自选列表，并标注「已收盘」等交易阶段：

![展开后的自选列表](docs/images/panel.jpg)

**挂在会话标题栏里**，跟宿主的「后台任务」同排，不抢输入框的位置：

![对话页中的行情胶囊](docs/images/in-chat.jpg)

## 功能

- **标题栏常驻胶囊**：注册在 `conversation.session.header.utilities`，由宿主布局排到「后台任务」之后、会话「⋯」之前，和头部按钮同一行、同尺寸，不再用固定像素和别的控件抢位置。
- **展开面板**：点击胶囊展开完整列表，显示名称、代码、现价、涨跌幅，并标注当前交易阶段（盘前 / 盘中 / 午休 / 收盘 / 休市）。
- **设置页**：左上角 `「自选行情」` 入口里管理股票列表、刷新间隔、总开关，保存即热生效并持久化（重启不丢）。
- **云备份 / 还原**：同一屏里可把自选股备份到云端（依赖 `dsh-xrxs-cloud` 薪云插件），换电脑或重装后按版本还原；改动后 10 秒自动备份（空列表不自动备份，防止误清空顶掉云端好数据），还原前自动把当前列表另存到本地 `.before-restore/`。
- **对话内管理**：直接跟 Agent 说「帮我加一只茅台」「刷新改成 5 秒」，会调用 `stock_ticker_manage` 工具。
- **红涨绿跌**：A 股配色，深色主题下自动换成更亮的红绿。
- **交易时段感知**：Asia/Shanghai 周一至周五 09:30–11:30、13:00–15:00 视为盘中轮询；午休、盘前只取一次快照。
- **失败自愈**：取数失败按 3s→6s→…→60s 退避重试（盘中封顶 10s），开机时网络晚就绪、临时断网都能自己恢复，不会把一条错误挂在面板上直到下一个交易时段。
- **收盘复核**：收盘价由 15:00 的集合竞价撮合，盘中最后一帧并不是收盘价（14:57–15:00 现价停在连续竞价最后一笔）。因此收盘后延迟 10 秒补一次拉取，把当日收盘价覆盖上去；同一交易日只复核一次，失败自动重试。
- **节假日自检**：开盘窗口内发现行情时间戳仍是上一交易日，即判定节假日休市——胶囊标注「休市（节假日）」，轮询自动降频为 60 秒一次的探测，下一个交易日开盘数据变新即恢复全速（无需维护节假日表，临时休市也自动覆盖）。
- **错误可读**：网络层失败会把 undici 的 `cause.code` 翻成人话——「DNS 解析失败」/「证书已过期」/「连接被拒绝」，而不是只有一句 `fetch failed`。
- **毛玻璃外观**：半透明白 / 深灰两套玻璃质感，跟随 DSH 主题（`body[data-ds-dark-theme]`）切换。

## 安装

插件以 DSH profile 的 bundle 方式加载。

```bash
# 1. 拿到代码
git clone https://github.com/AngChow/stock-ticker-plugin.git

# 2. 链接进你的 DSH profile（示例为 desktop）
cd ~/.dsh/profiles/desktop
pnpm add link:/绝对路径/stock-ticker-plugin

# 3. 在 profile 的 package.json 里把插件加入 bundles
#    dsh.profile.bundles 末尾追加 "stock-ticker"
```

也可以直接在 DSH 的「插件」页面安装，或使用 `plugin_manager` 工具：

```
plugin_manager(action=install_bundle, target=link:/绝对路径/stock-ticker-plugin)
```

装好后重启 DSH，右上角出现行情胶囊即成功。

## 配置

`cordis.patch.yml` 里的 `config` 作为首次安装的初始值：

```yaml
- insert:
    - id: stock-ticker
      name: 'stock-ticker'
      config:
        symbols: [sh600519, sh601688, sz300750]
        pollSeconds: 2      # 1–120
        enabled: true
```

此后以设置页存储的值为准（storageDomain 持久化），patch 层只在首次初始化时生效。

股票代码支持多种写法：`600519`、`sh600519`、`00700`、`AAPL`，添加时会自动规范化为腾讯接口格式。

## 数据源

| 场景 | 数据源 | 说明 |
| --- | --- | --- |
| 盘中行情 | 腾讯免费行情 `qt.gtimg.cn` | 毫秒级批量接口，默认 2 秒一轮（1–120 秒可配） |
| 添加 / 校验代码 | 腾讯（主）／ 涨乐财富通（兜底，可选） | 腾讯直接返回代码对应名称，秒级；仅当腾讯查不到或不可达时才回落到涨乐（5–14 秒，需 `HT_APIKEY`） |

涨乐接口延迟较高，因此**不做盘中轮询**；秒级行情全部走腾讯的结构化接口。新增股票同样腾讯优先，涨乐只在腾讯查无此代码时兜底——没配 `HT_APIKEY` 的同事不受影响，只是那类边界代码（如部分北交所标的）会添加失败。

`HT_APIKEY`（**可选**）从 `~/.htsc-skills/config` 读取，仅驻留内存，不落盘、不打印；读不到时自动跳过涨乐兜底，不做任何提示阻塞。

## 云备份（薪云）

自选股会被备份到云端，换机器 / 重装后不用重新录一遍。能力由 `dsh-xrxs-cloud`（薪云）提供，本插件只调 `ctx.cloud`，**不接触任何云端地址与密钥**；归属由服务端按「薪人薪事令牌」的 AI 中台令牌解析。

| 行为 | 时机 | 说明 |
| --- | --- | --- |
| 自动备份 | 改动设置后 **10 秒**（防抖） | 一串连续编辑只落一个版本；**列表为空时跳过**，避免误清空把云端好数据顶掉 |
| 首次补传 | 插件启动、本地已读完且云端还没有备份 | 老用户装上新版本、还没动过设置就换机，也能拿到历史列表 |
| 手动备份 | 设置页「备份到云端」 | 允许存空列表（明确意图），但会提示这份在还原时会被拦下 |
| 还原 | 设置页「从云端还原」→ 选版本 → 确认 | 先预览该版本里有几只股票，空备份不允许还原；覆盖前把当前列表另存到 `~/.xsh/plugin-data/stock-ticker/.before-restore/`（保留最近 10 份） |

云端文件固定为 `watchlist.json`，载荷里**只有业务数据、不含时间戳**——服务端按内容 SHA-256 去重，混进 `savedAt` 会让去重永远失效、点一次备份多一个版本。云端版本上限（每文件 10 个 / 每用户每插件 100MB）由薪云管理。

**降级**：薪云没装、没有 AI 中台令牌、断网、云端故障——本地功能一律照常，只在设置页显示一句不可用原因。云备份是增强，不是前置条件。

对外 HTTP 方法（`POST /api/stock-ticker`，与设置页同一套 RPC 信封）：

| method | 用途 |
| --- | --- |
| `cloud` | 云状态（**不联网**，读宿主缓存，可低成本轮询） |
| `backup` | 立即备份到云端 |
| `cloudVersions` | 云端版本列表（联网） |
| `cloudPreview` | 预览某版本（payload `{ version }`，省略取最新） |
| `restore` | 还原某版本（payload `{ version }`） |

Agent 侧对应 `stock_ticker_manage` 的 `cloud_status` / `backup` 两个 action。

## 开发

```bash
# 单元测试（引擎 + Client 冒烟 + 云备份，共 37 项）
node --test tests/

# 语法检查
node --check index.js && node --check client.js

# 云备份端到端自测（⚠️ 会打真实云端、用真实 AI 中台令牌，并清空该插件的云端版本历史，
# 所以不进 tests/、不随 npm test 跑；手动执行，只在本机本人账号下跑）
node scripts/cloud-e2e.mjs
```

`scripts/cloud-e2e.mjs` 的做法：把 `dsh-xrxs-cloud` 与 `stock-ticker` 两个插件的 `apply` 跑在同一个假 Cordis ctx 上，再直接调 `/api/stock-ticker` 的 RPC handler，因此覆盖的是「插件代码 → 云备份服务 → 平台接口」整条链路，不需要浏览器与登录态。

> 本插件是纯 JS，没有编译步骤：`lib/` 就是源码而不是构建产物，`prepack` 只跑一次语法校验，因此 `npm pack` 出来的包始终与工作区一致。

### 结构

```
index.js            Host 半区：行情引擎、/api/stock-ticker RPC、stock_ticker_manage 工具
client.js           Client 半区：conversation.session.header.utilities 标题栏胶囊 + sidebar.panellist/main 左上角配置页
lib/
  market-hours.js   交易时段判定（Asia/Shanghai，零副作用）
  normalize.js      股票代码规范化
  quotes-tencent.js 腾讯行情抓取与 GBK 解码
  zhangle.js        涨乐 queryIndicator 校验
locale/             中英文文案
tests/              引擎单测 + Client 冒烟 + 云备份（node --test）
scripts/
  cloud-e2e.mjs     云备份端到端自测（打真实云端，手动跑）
```

### 踩坑备忘

- **Client 半区必须声明 `inject: ['slots', 'locale']`**。Client 侧 Cordis 与 Host 一样有 inject 门控，未声明就访问 `ctx.slots` 会抛 `cannot get property "slots" without inject`，导致 client entry 变 failed、宿主 renderer 启动检查失败（整个 App 起不来）。
- **消费 `ctx.cloud` 必须走 `ctx.inject(['cloud'], ...)`**。薪云插件在 profile 的 bundle 列表里排在最后，本插件 `apply()` 执行时 `ctx.cloud` 还是 undefined，直接访问会让插件崩掉。`pluginKey` 显式传包名 `stock-ticker`（不要用数据目录名）。
- **云端载荷里绝不能放时间戳 / 随机 id**。服务端按内容 SHA-256 去重，混进 `savedAt` 就永远不去重；`scripts/cloud-e2e.mjs` 里有一条「同样内容连存两次必须 deduped」的断言守这个。
- **还原不能默认取最新版就覆盖**。用户清空的列表如果是「最新版」，还原等于把事故现场搬回来；所以这里是「自动备份跳过空列表 + 还原先预览该版本的股票数 + 空备份直接拦下 + 覆盖前落本地快照」。
- **主题切换用 `body[data-ds-dark-theme]`，不要用 `@media (prefers-color-scheme: dark)`**。DSH 的主题是应用内设置，未必与系统外观一致。

### 已知限制

- 节假日/临时休市由行情时间戳自检识别（见「节假日自检」）：判定生效前的首次拉取仍是一次全速请求，之后降频探测期约 60s 一请求。
- 北交所 / 美股代码为尽力而为，以腾讯接口覆盖范围为准。

## License

MIT
