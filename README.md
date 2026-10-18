# TapePack

DeWEB（TapeOut 生态）链上前端压缩工具：把静态站点压缩为自解压产物，直接降低上链 Gas——**压缩比 ≈ 省钱比**（实测 ~228 gas/字节，成本与字节数线性）。

- 方案：[PROPOSAL.md](PROPOSAL.md) · Phase 0 验证报告：[PHASE0-REPORT.md](PHASE0-REPORT.md)（GO） · TapeCode 对接：[docs/TAPECODE.md](docs/TAPECODE.md)
- 原理：网站逐字节存于 SiteRegistry（24KB 分块合约代码），现有外壳无解码约定 → TapePack 产物 = 极小 loader（原生 `DecompressionStream` 解压）+ gzip 档案（`.tpk`），在**未修改**的 TapeKit 内核/查看器/SW 网关下直接运行。
- 支持链：BNB Smart Chain / X Layer / Base（同源合约，费用模型按链区分，含 L2 L1 数据费）。

## 快速开始

```bash
npm install
npm test                                   # tpk 编解码 / 部署计划 / 分链成本 / MCP 冒烟 / 剪枝 / 分卷 / loader / 增量 / 服务费 / 首屏分卷与内嵌 / 加载策略 / JPEG 元数据
npm run pack:fixture                       # 压缩示例站点 → test/out-fixture
npm run sim                                # 沙盒模拟器（复用真实 TapeKit frame.html）双模式 13/13
npm run check:sandbox                      # 沙盒回归（无头 Chrome）：13 项双模式 + 基准各站渲染 + 懒加载路由 + Worker + 延后卷（沙盒 / 真域名）
node scripts/loadtime.mjs                  # 加载耗时（模拟读链延迟）：各站首屏出现 / 图片到齐时间
```

CLI（`packages/core/src/cli.mjs`）：

```bash
node packages/core/src/cli.mjs pack <站点目录> <产物目录> [--preset fast|balanced|max] [--single] [--strategy auto|speed|gas]
node packages/core/src/cli.mjs pack <站点目录> <产物目录> --base 1.2.344      # 增量：以链上现有档案为基准，只打变化的文件
node packages/core/src/cli.mjs pack <站点目录> <产物目录> --base-dir <上次产物>  # 增量：以上次产物目录为基准
node packages/core/src/cli.mjs estimate <目录> --chain all          # 三链费用对比（实时 gasPrice + L1 数据费）
node packages/core/src/cli.mjs inspect <名字|容器地址>               # 盘点链上站点
node packages/core/src/cli.mjs diff <产物目录> --site <名字|容器>     # 最小增量更新计划
node packages/core/src/cli.mjs plan <产物目录> --container 0x...      # 全量部署 calldata（钱包签名用）
```

## 网页版：压缩 + 直接上链

`packages/web`（纯静态，浏览器内完成；界面按 `design/` 设计稿实现）：拖入站点文件夹 / zip → 压缩前分析（剪枝可勾选保留；有 JPEG 时可选有损压缩）→ 分阶段压缩（含图片优化，见下）→ 能省多少（三链费用）→「连接钱包上传」：连接钱包（扩展 / WalletConnect 扫码）、选链与容器、交易计划、上传、完成，只传变化的文件。也可输入已在链上的站点名 / 容器地址，读回链上文件估算节省并重新上传。上链采用与 TapeCode 相同的操作员模式，主钱包只需确认两笔。详见 [docs/UPLOAD.md](docs/UPLOAD.md)。

### 使用统计（TapeMeter）

网页版内置 [TapeMeter](https://github.com/chenthewho/TapeMater) 埋点（`packages/web/src/meter.js`，SDK 在 `src/vendor/tapemeter.js`，随站点打包上链），用来看付费漏斗卡在哪一步、在什么外壳环境里：只发事件名和分类属性（不含文件、钱包地址、交易），没有 cookie 和持久访客 ID，浏览器开启 DNT / GPC 时不发；数据发到 `https://tapemeter.meowoo.site`。`vite dev` 和 `?e2e=1` 默认不上报，本地调试在 `packages/web/.env.local` 写 `VITE_TM_ENDPOINT=http://127.0.0.1:8787/e`。事件清单见 TapeMeter 的 `docs/PROPOSAL.md` §9。

## MCP（面向 TapeCode 等 AI 构建器）

```json
{ "mcpServers": { "tapepack": { "command": "npx", "args": ["-y", "@tapepack/mcp"] } } }
```

工具：`tapepack_compress`（压缩+报告）、`tapepack_estimate`（三链费用）、`tapepack_inspect`（链上盘点）、`tapepack_diff`（增量计划，含可直接发送的 calldata）。不持有密钥。

## 产物形态

| 模式 | 文件 | 适用 |
|---|---|---|
| 单页（默认） | `index.html`（loader 引导段 ~3.5KB；渲染段在档案内）+ 首屏卷 `g0.tpk`（gzip 文本）/ `g1.tpk`（存储，可选）+ 延后卷 `g2.tpk`（懒加载路由）/ `g3.tpk`（图片 / 媒体） | 单页站点 |
| 多页（自动） | `tpk-loader.js`（共享引导）+ 每个 HTML 页一个 ~350B 入口 + 档案卷（内嵌的首屏卷在 `tpk-base.js`） | 多页站点：每页 URL 可直达（有扩展名的路径不走 fallback） |
| `--single` | 单个 `index.html`（base64 内嵌档案） | fetch 链路意外时的逃生门 |

加载提速（见 [BENCHMARK](docs/BENCHMARK.md)「加载速度」）：**首屏分卷**——图片 / 媒体和懒加载路由放进延后卷，首屏渲染不等它们，loader 先挂起这些引用、文件到了再补上；**首屏卷内嵌**——首屏卷合计 ≤16KB 时以 base64 内嵌进入口（单页）或 `tpk-base.js`（多页），打开时少一次串行读链。两项都要多花一点 gas，**按站点自动选**（`--strategy auto`，缺省）：多花的 gas 超过整站的 5%、或不能让首屏更快就不开——几 KB 的小站省钱优先，图片多的站点加载优先（模拟读链下媒体站首屏 7.0s → 1.3s，只多 0.1% gas）；`speed` 总是开、`gas` 都不开，结果页写明选了什么。

更新用**增量打包**（分层追加）：以链上现有档案为基准（`pack --base <站点名>`，网页版选好容器后自动进行），只把变化 / 新增的文件打成增量卷 `d<N>.tpk`（文本）/ `d<N>s.tpk`（存储）/ `d<N>l.tpk`、`d<N>m.tpk`（延后），删除的路径写进卷内 `.tpk-del.txt`，旧卷原样保留；loader 按卷序合入、后者覆盖。一次更新只需上传增量卷 + loader 入口（卷表在入口里；多页站点的 `tpk-base.js` 不变）。读基准时只下载首屏文本卷，存储卷、延后卷按卷索引判断变化、不下载。过期内容超过一半或增量卷超过 8 个时自动整体重打（压实）。再用 `diff` 以链上文件为粒度比对，只传变化的文件。

## 阶段状态

- **Phase 0**（完成）：真实沙盒 13/13、成本模型主网校准（228.4 gas/字节实测）
- **Phase 1**（本仓库当前）：优化管线（esbuild bundle/minify、sharp 无损图片、永不变大）、`--single`、分链成本、链上 inspect/diff、MCP Server
- 已完成（Phase 1 后续）：Web 在线压缩站、引用图剪枝、档案分卷 + 大文件分片、分类型基准（[docs/BENCHMARK.md](docs/BENCHMARK.md)）、Web Worker / `import.meta.url` 支持（按需打包）、loader 瘦身（index.html ≤3KB）、真实框架应用兼容（Vite + React / Vue 懒加载路由，见 BENCHMARK）
- 真实上链（2026-10-17，X Layer `tape://1.2.344.tape/`）：多页示例站点 5 个文件链上 SHA-256 与产物逐字节一致，首页与 `page2.html` 在浏览器中直接打开正常
- 增量更新（分层追加）：分叉 X Layer 实测改一页只传增量卷 + 入口 3,047B（整站 67,960B），上链后读回与本地逐文件一致
- 加载提速（2026-10-17）：首屏分卷（延后卷 + loader 挂起还没到的文件）、首屏卷内嵌（单页进 `index.html`、多页进 `tpk-base.js`），按加载策略逐站自动选（小站省钱优先、gas 节省与之前持平）；模拟读链下媒体站首屏 7.0s → 1.3s，沙盒回归 23 项通过；尚未在真实链上部署验证
- 网页版图片优化（2026-10-18）：wasm 编码器在 Worker 里跑（`packages/web/src/images.js`）。PNG 用 oxipng 无损重压（像素逐个不变；真实截图 / 图标实测省 5%～29%）；JPEG 有损（mozjpeg 质量 78）需用户勾选，带拍摄方向或广色域配置文件（Display P3 / Adobe RGB）的跳过，sRGB 配置文件按三原色识别后放行（`core/src/jpeg-meta.mjs`）。不改文件名与格式。编码器只在有图片时按需下载，进延后卷，首屏卷不变（1.90MB）；真实 TapeKit 沙盒（不透明来源）里实测通过——Worker 必须是经典脚本从 blob 启动（模块 Worker 会被当成跨源拒绝），Emscripten 胶水要传 `locateFile`（blob 地址不能当 URL 基准）
- 待办：网页版部署到 https 域名后的 WalletConnect 真机验证（见 [docs/UPLOAD.md](docs/UPLOAD.md)「待验证」）、更多真实应用 / 框架兼容、zopfli / 字体子集化
- 切片文件 / wasm 延后加载（2026-10-17）：只经运行时 fetch 取用的 wasm、未被首屏引用的大媒体（含 >7.8MB 切片）进延后卷，且与懒加载 JS 分卷；loader 等分片所在卷到齐再拼回，fetch 原路径会等它。TapePack 网页版首屏卷 5.65MB → 1.89MB（g0 + g1），本地把 wasm 卷延迟 8 秒时页面 0.4 秒出来、点「压缩」等 wasm 到齐后完成；沙盒回归 23 项通过。尚未在真实链上部署验证
- 流水线写入两道保险（2026-10-17）：上传 / 退款前先等临时钱包在途交易落定（`waitIdle`，超时报「还有交易在排队」、不自动重试），出过错的上传之后逐笔发送
- 待办：用小站点在 X Layer 真实上传一次验证流水线写入（节点是否接受 nonce 跳号、实际速度）
