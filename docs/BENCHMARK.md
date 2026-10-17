# TapePack 分类型站点基准报告

> 2026-10-17 · balanced 预设（无损）为默认；media-lossy 为 max+WebP 有损对照。
> 复现：`node scripts/gen-fixtures.mjs && node scripts/benchmark.mjs`；沙盒回归 `npm run check:sandbox`（无头 Chrome 跑 13 项 + 各站渲染 + vite-react 路由 + tool Worker）；手动预览 `npm run sim` 后开 `http://127.0.0.1:8124/preview.html?site=<名>`。

## 总表

> 已含 loader 瘦身（index.html 7.7KB → 2.95KB）与多页入口（每个 HTML 页可直接访问，见下文）。多页入口让 landing / docs 的 gas 节省从 57.1% / 91.3% 降到 45.7% / 83.8%——每页多一个链上文件，换来所有页面 URL 可达。

| 站点 | 类型 | 输入 | 剪枝 | 产物 | 体积节省 | **gas 节省** | 卷/分片 |
|---|---|---|---|---|---|---|---|
| landing | 展示站（多页+SVG） | 12.2KB | -3 文件 | 9.2KB | 24.5% | **36.1%** | 1 卷 + 3 页入口 |
| spa | 单页应用（构建产物 JS/CSS/JSON/map） | 96.0KB | -1 | 20.8KB | 78.3% | **78.3%** | 1 卷 |
| media | 重媒体（噪点照片级图片） | 1.93MB | -1 | 939KB | 51.4% | **51.5%** | 2 卷 |
| media-lossy | 同上（max + WebP 有损对照） | 1.93MB | -1 | 798KB | 58.8% | **58.8%** | 2 卷 |
| tool | 工具站（Worker + 9MB wasm） | 9.45MB | -3 | 9.46MB | 0% | 0% | 3 卷 / 1 文件分片 |
| docs | 文档站（10 页 + 大量未引用源稿） | 100KB | -8 | 13.0KB | 87% | **83.6%** | 1 卷 + 11 页入口 |
| vite-react | **真实框架应用**（Vite 8 + React 19 + React Router 懒加载） | 319KB | 0 | 138.2KB | 57.7% | **57.9%** | 2 卷 |
| vite-vue | **真实框架应用**（Vite 8 + Vue 3.5 + Vue Router 懒加载） | 155KB | 0 | 90.7KB | 42.8% | **43.7%** | 2 卷 |

要点：

- **文本为主的应用（SPA/文档站）收益最大**：80%~84%。文档站的剪枝把设计源稿、三个工程 md 全部剔除。
- **小文件多时费用收益 > 体积收益**：landing 省 38.0% 字节、45.7% gas——14 个文件合并成 5 个（3 页入口 + 共享引导 + 档案），省掉了每文件的链上固定开销（路径/类型串、SHA 声明、调用开销）。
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

按需打包：无 ES 模块的站点剥离模块图，无任何脚本的站点再剥离运行时映射（`renderBootJs` 的 `modules` / `runtime`，判定从宽）。代价：有脚本的小站渲染段 gzip 后约 +0.6KB（landing gas 节省 45.7% → 40.4%，含其后增量合入逻辑），纯静态站基本不变（docs 83.8% → 83.4%）。

另修测试外壳 `sim.html` 的同类竞争（监听晚于沙盒就绪，单文件模式约 1/10 卡住），修后双模式各连续 10–20 次全部通过。

## 已知限制（后续工作）

- **Worker 剩余边界**：module worker 内的相对 `import`（Worker 不继承页面的 import map）、`SharedWorker`、Worker 内再起 Worker、Worker 内 `XMLHttpRequest` 未覆盖。
- **查看器内的前端路由跳转**：查看器外壳拦截站内链接点击做整页导航，且不把目标路径交给页面，所以 SPA 在查看器里点链接会回到首页（不经 TapePack 的 SPA 同样如此）；网关 / 扩展真域名模式不受影响。
- 非字面量的动态 `import(变量)` 无法静态改写（构建工具产物一般都是字面量）。
- loader 固定成本：index.html 2.95KB + 档案内约 2.3KB。引导段再压需手写（中文错误文案每字 3 字节，约占 300B）。
- 单文件 >8.4MB 走分片，但整站仍受 32MB 内存量上限（loadSite）约束。

## 结论

TapePack 对「文本为主 + 常规图片」的站点（DeWEB 上绝大多数 TapeCode 生成应用）可稳定拿到 **50%~90% 的上链费用节省**；对高熵 wasm 型工具站不产生体积收益但保证平台合规（分片/分卷）。建议 Web UI 默认 balanced，引导用户在含照片时开启 max 档。
