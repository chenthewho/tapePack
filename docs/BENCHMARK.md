# TapePack 分类型站点基准报告

> 2026-10-17 · balanced 预设（无损）为默认；media-lossy 为 max+WebP 有损对照。
> 复现：`node scripts/gen-fixtures.mjs && node scripts/benchmark.mjs`；沙盒回归 `npm run check:sandbox`（无头 Chrome 跑 sim 13 项 + 各站渲染 + Vite 路由 + tool Worker + 延后卷样例，共 23 项）；加载耗时 `node scripts/loadtime.mjs`（模拟读链延迟，见「加载速度」）；手动预览 `npm run sim` 后开 `http://127.0.0.1:8124/preview.html?site=<名>`（可加 `&rtt=600&bw=200` 模拟读链）。

## 总表

> 已含 loader 瘦身、多页入口（每个 HTML 页可直接访问）与加载提速（首屏分卷 + 首屏卷内嵌，按「加载策略」逐站自动选，见「加载速度」）。括号里是加载提速之前的 gas 节省：自动策略下小站不开要多花 gas 的加载提速，各站与之前相差 0~0.2 个百分点（渲染段略大）。

| 站点 | 类型 | 输入 | 剪枝 | 产物 | 体积节省 | **gas 节省** | 加载策略 / 卷布局 |
|---|---|---|---|---|---|---|---|
| landing | 展示站（多页+SVG） | 12.2KB | -3 文件 | 9.3KB | 23.3% | **35.2%**（36.1%） | 省钱优先（内嵌要多 14.7% gas）：g0 + 3 页入口 |
| spa | 单页应用（构建产物 JS/CSS/JSON/map） | 96.0KB | -1 | 21.0KB | 78.1% | **78.1%**（78.3%） | 无可做：g0（17KB，超内嵌上限） |
| media | 重媒体（噪点照片级图片） | 1.93MB | -1 | 942KB | 51.3% | **51.4%**（51.5%） | 加载优先（各多 0.1% gas）：g0 内嵌 + g3 延后（全部图片） |
| media-lossy | 同上（max + WebP 有损对照） | 1.93MB | -1 | 800KB | 58.6% | **58.7%**（58.8%） | 同上 |
| tool | 工具站（Worker + 9MB wasm） | 9.45MB | -3 | 9.46MB | 0% | 0%（0%） | 无可做：g0 + g1 + g1b（Worker 站不分卷）/ 1 文件分片 |
| docs | 文档站（10 页 + 大量未引用源稿） | 100KB | -8 | 13.1KB | 86.9% | **83.5%**（83.6%） | 省钱优先（内嵌要多 11.1% gas）：g0 + 11 页入口 |
| vite-react | **真实框架应用**（Vite 8 + React 19 + React Router 懒加载） | 327KB | 0 | 138.3KB | 57.6% | **57.9%**（57.9%） | 无可做：主包是最慢的一卷，图片延后也不更快 |
| vite-vue | **真实框架应用**（Vite 8 + Vue 3.5 + Vue Router 懒加载） | 159KB | 0 | 90.9KB | 42.7% | **43.6%**（43.7%） | 同上 |

另有回归变体（不计入结论，均用 `strategy: 'speed'` 强制开启）：`vite-react-lazy` / `vite-vue-lazy` 把只有几百字节的懒加载路由也拆进延后卷，`lazy` / `lazy-embed` 是延后卷专用样例（`test/fixture-lazy`，覆盖各种引用方式）。

要点：

- **文本为主的应用（SPA/文档站）收益最大**：80%~84%。文档站的剪枝把设计源稿、三个工程 md 全部剔除。
- **小文件多时费用收益 > 体积收益**：landing 体积省 23.3%，gas 省 35.2%——14 个文件合并成 5 个（3 页入口 + 共享引导 + 档案），省掉了每文件的链上固定开销（路径/类型串、SHA 声明、调用开销）。
- **真实图片媒体可压**：无损档（PNG 重编码）51%；允许 WebP 有损再 +7 个百分点。噪点图是最坏情况，真实照片通常更高。
- **高熵二进制（随机/已压缩 wasm）不可压**：tool 站 0%（档案头与 loader 抵消了剪枝收益）。但结构能力全部生效：9MB wasm 自动分片 2 段、存储组分 3 卷、全部 ≤8.4MB 平台上限。
- 所有站点的每卷均通过 roundtrip 字节校验、无文件变大校验、分片拼回校验。

## 逐站预览（真实 TapeKit 沙盒渲染）

| 站点 | 渲染 | 截图 |
|---|---|---|
| landing | 通过（Acme 展示，多页导航可用） | ![landing](benchmark-shots/landing.png) |
| spa | 通过（计算台运行，结果输出正常） | ![spa](benchmark-shots/spa.png) |
| media | 通过（14 图全部加载） | ![media](benchmark-shots/media.png) |
| media-lossy | 通过（视觉与无损档无明显差异，q82 WebP） | ![media-lossy](benchmark-shots/media-lossy.png) |
| tool | 通过（点「计算」：Worker 从档案取回分片拼合的 9,449,529B wasm，字节数精确） | ![tool](benchmark-shots/tool.png) |
| docs | 通过（10 页导航） | ![docs](benchmark-shots/docs.png) |
| vite-react | 通过（沙盒与网关两种外壳：首页取 `data.json`、懒加载「关于」「图库」、图库动态 CSS 与大图、深链 `/gallery`） | ![vite-react](benchmark-shots/vite-react.png) |
| vite-vue | 通过（沙盒与网关：首页 `data.json`、scoped 样式、「关于」页 Vue 字符串化静态 HTML 中的图片、懒加载「图库」） | ![vite-vue](benchmark-shots/vite-vue.png) |

## 本轮基准暴露并修复的问题

1. **sharp 从未真正运行**（严重）：`await import('sharp')` 返回命名空间不可直接调用，此前被 try/catch 静默吞掉——图片优化在 Node 侧一直空转。修复为 `.default` 互操作后，media 站从 -0.4% 变为 **-51.4%**。
2. **晚注入场景 DOM 生命周期事件缺失**：预览沙盒/直开模式下文档早已 `complete`，站点脚本注册的 `DOMContentLoaded`/`load` 监听器永不触发（SPA 白屏）。loader 现在在此场景补发合成事件，正常加载流程不受影响。
3. **有损档候补逻辑缺陷**：旧逻辑只在原生重编码失败时才尝试 WebP，高熵图片全部漏过。改为多候选取最小（PNG 重编码 / mozjpeg / WebP 谁小用谁）。

## Worker 支持（基准后补）

原限制：blob 模块里 `import.meta.url` 为 blob 地址，`new Worker(new URL('../w.js', import.meta.url))` 直接抛错；建起的 blob Worker 内 `fetch('./x.wasm')` 也命中不了档案。现方案（loader 内）：

1. **`import.meta.url` 改写**：包内 JS 中的 `import.meta.url` 替换为该文件的站点虚拟地址（沙盒下 `https://site.tape.invalid/app/main.js`），相对 URL 照常解析。
2. **`Worker` 构造拦截**：命中档案的脚本以 blob 启动，头部注入垫片——按 worker 的虚拟地址把 `fetch` / `importScripts` 映射回档案 blob（含分片拼回的大文件）。未命中的地址原样交给原生 Worker。
3. **按需打包**：仅当站点脚本（含 HTML 内联）出现 `Worker(` 或 `import.meta.url` 时保留这段（~1.3KB）；其余站点 loader 不变（+20B）。

真实 TapeKit 沙盒（不透明来源 + CSP `worker-src blob:`）下 tool 站交互通过；sim 双模式 13/13 不变。

另修：`preview.html` 原先在下载完全部档案后才挂 `message` 监听，大档案站点（tool 9MB）的 `hp-ready` 会先发出而丢失，导致沙盒白屏；改为监听就绪后再加载沙盒。

## loader 瘦身（基准后补）

loader 原为单个 ~7.7KB 的未压缩 index.html。现拆为两段：

- **引导段**（留在 index.html，**2.95KB**）：取档案组 / base64 内嵌解码、`DecompressionStream` 解压、TPK1 解析（越界校验保留）、错误页。
- **渲染段**（`.tpk-boot.js`，放进 gzip 文本组首位）：类型映射、分片拼回、路由、路径/CSS/脚本改写、Worker 支持。引导段解压后以 blob 脚本执行它（与站点脚本同一 CSP 前提，不引入 eval），经 `window.__tpk` 交棒。

渲染段 minify 后 5.3KB（含 Worker 支持 6.6KB），gzip 后在档案中约 2.3KB（2.7KB），每站净省约 2.5KB（≈57 万 gas）。landing 总产物 9.2KB → 6.6KB。沙盒双模式 13/13、六站真实沙盒渲染（含 tool 站 Worker 交互）全部通过。

## 多页入口（链上实测后补）

`tape://1.2.344.tape/page2.html` 实测 404：内核对**有扩展名的路径不走 fallback**（SPEC §6），档案里的 `page2.html` 在链上不存在就无法直达；沙盒查看器里 loader 也看不到地址栏路径。现方案（HTML 页数 > 1 时自动启用，`pages` 选项可强制）：

- 共享引导脚本 `tpk-loader.js`（~2.7KB，只上链一份）；
- 每个 HTML 页面在原路径放一个 ~150–400B 入口：本页 `<title>` + `TPK=[本页路径, 到站点根的前缀]` + 引用 `tpk-loader.js`。子目录页面（`docs/a.html`）带 `../` 前缀，档案按站点根取。
- 查看器预取链上全部 `.js`（`viewer.js` loadEntry），所以入口引用的引导脚本在渲染前就位；站内链接点击经查看器导航到入口文件，同样正确。

验证：真实沙盒下 landing `about.html`、docs `0.html` 作入口渲染正确；直开 `/page2.html` 正确；sim 双模式 13/13（sim 已按查看器规则预取 `.js`）。

## 真实框架应用兼容（基准后补）

用 Vite 8 + React 19 + React Router（`test/fixture-vite-react`）与 Vite 8 + Vue 3.5 + Vue Router（`test/fixture-vite-vue`）的真实构建产物（源码见各自 `-src`）实测，原 loader **懒加载路由全部失效**：

| 问题 | 原因 | 修复（loader 渲染段） |
|---|---|---|
| `Failed to resolve module specifier './About-x.js'` | blob 模块里相对 `import()` 无法以 blob 地址为基准解析 | 指向档案 JS 的相对 / 根路径说明符改写为裸说明符 `tpk:<路径>`，注入 import map 指向各自 blob（循环依赖也成立）；含 Vite 8 / rolldown 的反引号 `` import(`./x.js`) `` |
| 预加载助手报 `Invalid relative url` | Vite 用 `import.meta.resolve` 求依赖地址 | `import.meta.url` / `import.meta.resolve` 一律换成文件的站点虚拟地址 |
| 懒加载页的 CSS、React 设置的 `<img src>` 404 | 运行时赋值的地址不经过渲染时的 DOM 改写 | 接管 `setAttribute` 与 `img.src` / `link.href` / `script.src` 等属性 setter，赋值时即换成 blob（`<a href>` 不动）；XHR GET 同样映射（axios） |
| 查看器里 React Router 落到 404 | 沙盒地址是外壳的 `/viewer/frame.html` | 沙盒内 `history.replaceState` 到本页站点路径（须用外壳来源拼绝对地址） |
| 偶发读到默认样式 | 站点脚本早于样式表加载完执行 | 执行脚本前等样式表就绪（浏览器「阻塞脚本的样式表」语义） |
| Vue「关于」页静态图片 404 | Vue 编译器把大段静态模板字符串化，经 `innerHTML`（Chrome 下为 TrustedHTML 对象）插入，`<img src>` 不经过 setAttribute | 接管 `innerHTML` / `outerHTML` / `insertAdjacentHTML` / `createContextualFragment`，解析前改写 HTML 字符串里的资源地址（含 TrustedHTML；页面强制 Trusted Types 时退回原值）；同样覆盖 `v-html`、React `dangerouslySetInnerHTML` |
| JS 插入的 `@font-face` 字体 404（TapePack 网页版自身） | 运行时写入 `<style>` 的 `url()` 不经过渲染时的 CSS 改写，浏览器按原地址请求，站内文件只在档案里 | 接管 `<style>` 的 `textContent` / `innerHTML` / `innerText` 与追加文本节点、`CSSStyleSheet.insertRule` / `replace` / `replaceSync`、`new FontFace(…, 'url(…)')`，写入时改写 `url()` 为 blob；`<style>` 里指向延后文件的到了再改写一次 |

按需打包：无 ES 模块的站点剥离模块图，无任何脚本的站点再剥离运行时映射（`renderBootJs` 的 `modules` / `runtime`，判定从宽）。代价：有脚本的小站渲染段 gzip 后约 +0.6KB（landing gas 节省 45.7% → 40.4%，含其后增量合入逻辑），纯静态站基本不变（docs 83.8% → 83.4%）。

另修测试外壳 `sim.html` 的同类竞争（监听晚于沙盒就绪，单文件模式约 1/10 卡住），修后双模式各连续 10–20 次全部通过。

## 加载速度：首屏分卷 + 首屏卷内嵌，按站点自动选（基准后补）

### 链上加载慢在哪

用与查看器 / 网关同一份 TapeKit 内核实测 X Layer 上的 `1.2.344.tape`（多页示例站，5 个文件共 7KB）：名字解析 4.3–6.3 秒、整站读取 4.4–5.1 秒、30–36 个 HTTP 请求、网络传输约 46KB（内容的 6.5 倍：十六进制 ×2、两家节点核对 ×2、JSON / ABI 开销）。内核读一个文件是「文件信息 + 内容」两轮多节点核对，批次之间串行，每轮 0.3–1 秒；公共节点吞吐实测 45–350 KB/s。所以加载时间 ≈ 串行读链轮数 × 往返 + 字节 ÷ 吞吐：压缩减少字节，**减少串行轮数**是另一半收益。

原布局的串行链：入口（多页还有 `tpk-loader.js`）→ 全部档案卷（并行，但要等最慢的那卷，图片 / 媒体卷往往最大）→ 渲染。

### 做法

- **首屏分卷**（`firstscreen.mjs`）：图片 / 媒体（被首屏样式表引用的除外）、只经 `import()` 加载的懒加载路由模块及其独有依赖、由 JS 运行时插入的路由样式，放进延后卷 `g2`（文本）/ `g3`（存储）；延后文件合计不足 16KB 时并回首屏卷。卷表标志位 2 = 延后卷，首屏渲染不等它；卷索引 `.tpk-index.json` 提前列出延后卷内容。
- **loader 挂起还没到的文件**：图片类引用（HTML 属性、`innerHTML` 字符串、运行时 `img.src` / `setAttribute`）先挂起、到了再补上；`fetch` / XHR 等到文件到达再应答；`import()` 懒加载模块等它所在的卷再按 blob 地址加载（延后模块之间的静态 import 直接写成 blob 地址，环状的在打包时留在首屏）；脚本、样式表等阻塞资源若意外在延后卷里（增量层叠可能出现）先等到再渲染——分错只影响快慢、不影响正确。延后存储卷（图片）一开始就并行取；延后文本卷（懒加载路由）用到时或首屏渲染完后再取。没有延后卷的站点剥离这段代码（`TPK_LAZY`）。
- **首屏卷内嵌**（`embedVolumes`）：所有首屏卷合计 ≤ 16KB 时以 base64 内嵌——单页站点内嵌在 `index.html` 里，入口读到就能渲染；多页站点放进 `tpk-base.js`（查看器预取全部 `.js`、网关下浏览器并行取两个脚本，与 `tpk-loader.js` 同一轮，且增量更新时不变、不重传）。只要还有首屏卷要读链（并行取，内嵌其余的不省时间）就一个都不内嵌——单独内嵌 ≤1KB 的小卷看似省一个文件，但每次增量更新都随入口重传，更新一次就亏回去。
- **加载策略**（`strategy.mjs`，`pack --strategy auto|speed|gas`，缺省 auto）：两项提速都多花一点 gas（延后支持 ~1.35KB、可能多一个卷文件；base64 多 1/3），对大站是零头、对几 KB 的小站是一大截。auto 档逐站估算「多花的 gas ÷ 整站上链 gas」，超过 5% 就不开（小站本来读链就少，省钱优先）；首屏分卷另要求真能让首屏最慢的一卷少 16KB 以上（Vite 应用的主包本来就最慢，把路由图片挪走首屏也不会更快，就不分）。文本组按实际 gzip 大小估算。speed 档总是开、gas 档都不开；结果页 / 报告 `layout.strategy` 写明选了什么、各多花多少。
- 附带：loader 最小化改为 UTF-8 输出（esbuild 原先把中文错误文案转义成 `\uXXXX`，每字 6 字节），引导段按卷表剥离延后 / 内嵌处理，单页 `index.html` 3617B → 3555B。

### 结果（`node scripts/loadtime.mjs`：每读一个文件 2 × 600ms + 字节 ÷ 200KB/s，按查看器流程；计时不含名字解析等新旧相同的固定开销）

| 站点 | 首屏出现 原 → auto | 全部图片到齐 原 → auto | 说明 |
|---|---|---|---|
| media | 7.00s → **1.28s** | 7.02s → 7.06s | 加载优先：首屏卷内嵌、930KB 图片卷延后，页面立刻出来，图片随后到（总时长受带宽限制不变） |
| media-lossy | 6.33s → **1.27s** | 6.33s → 6.34s | 同上 |
| landing / docs | 3.68s → 3.69s | — | 省钱优先，不变；`--strategy speed` 可到 2.5s（gas 节省降到 23.6% / 81.0%） |
| spa | 2.54s → 2.54s | — | 首屏卷 17KB 超内嵌上限 |
| vite-react / vite-vue | 2.88s / 2.68s → 2.87s / 2.67s | — | 首屏被 88KB / 41KB 的主包限制 |
| tool | 40.6s → 40.6s | — | 9MB wasm 首屏就要（Worker 站不分卷） |

网关 / 扩展（真域名，Service Worker 逐个请求读链）的串行轮数与查看器相同，收益同向。

### 代价与增量更新

- gas：auto 档下各站与加载提速之前相差 0~0.2 个百分点（见总表括号），开了提速的大站各项多花 ≤0.2%。`--strategy speed` 的代价（小站）：landing 36.1% → 23.6%（约多 46 万 gas，BNB Chain 上约几美分）、docs 83.6% → 81.0%。单项开关：`--no-embed` / `--no-lazy`（MCP `embed: false` / `lazy: false`）。
- 增量更新：多页示例站「改一页」原来上传 3,598B（tpk-loader.js + d1.tpk，93 万 gas），现在 3,536B（92 万 gas）。首屏卷内嵌的多页站点内嵌卷在 `tpk-base.js`，增量时不变不重传；单页站点的内嵌卷在 `index.html` 里，每次更新随入口重传（≤ 16KB × 4/3）；以首屏卷在链上的布局为基准的增量不内嵌新增量卷。
- 读增量基准（`fetchBase`）时，卷索引列出的存储卷与延后卷都不下载；内嵌卷从卷表 / `tpk-base.js` 直接解出。已用真实链上站点 `1.2.344.tape`（旧布局）只读验证：卷表解析、基准读取与增量打包正确。

### 验证

单元测试覆盖分类、分卷与索引、内嵌规则、加载策略（小站省钱优先 / 图片多的站点加载优先 / 无收益不分卷 / 三档）、卷表解析（含旧格式）、渲染段 16 种剥离组合、增量沿用内嵌卷与延后增量卷（`test/firstscreen.test.mjs`）。网页版实测：landing 结果页显示「小站，省钱优先……内嵌要多花 14.7% 的 gas，没有开启」，media 显示两项提速各多 <0.1% gas。沙盒回归新增 `test/fixture-lazy`：HTML `<img>` / `srcset`、`insertAdjacentHTML`、模板先建后插（Vue 静态提升的形态）、`new Image().src`、`setAttribute`、`fetch` / XHR、懒加载模块（静态依赖一个在延后卷、一个在首屏，`import.meta.url` 正确）、JS 插入的路由样式（`url()` 指向另一个延后卷），在沙盒（加读链延迟，确认代码确实跑在「文件还没到」的窗口里）与真域名直开两种外壳下全部通过；Vite React / Vue 强制拆路由的变体同样通过。

## 已知限制（后续工作）

- **Worker 剩余边界**：module worker 内的相对 `import`（Worker 不继承页面的 import map）、`SharedWorker`、Worker 内再起 Worker、Worker 内 `XMLHttpRequest` 未覆盖。
- **查看器内的前端路由跳转**：查看器外壳拦截站内链接点击做整页导航，且不把目标路径交给页面，所以 SPA 在查看器里点链接会回到首页（不经 TapePack 的 SPA 同样如此）；网关 / 扩展真域名模式不受影响。
- 非字面量的动态 `import(变量)` 无法静态改写（构建工具产物一般都是字面量）。
- loader 固定成本：index.html 约 3.5KB（不含内嵌档案）+ 档案内渲染段 gzip 后约 2.5–3.9KB（按站点用到的模块图 / 运行时映射）；有延后卷时再多约 1.3KB。
- 延后卷边界：运行时 `el.style.backgroundImage = 'url(…)'` 这类样式属性赋值不改写（加载提速之前同样不支持）；起 Worker 的站点不分卷；多页站点按所有页面的并集判断首屏，没有按页拆卷；内嵌用 base64（多 1/3），更省的编码（如 base122）留待后续。
- 单文件 >8.4MB 走分片，但整站仍受 32MB 内存量上限（loadSite）约束。

## 结论

TapePack 对「文本为主 + 常规图片」的站点（DeWEB 上绝大多数 TapeCode 生成应用）可稳定拿到 **50%~90% 的上链费用节省**；对高熵 wasm 型工具站不产生体积收益但保证平台合规（分片/分卷）。建议 Web UI 默认 balanced，引导用户在含照片时开启 max 档。
