# 开发记录与技术细节

本文件记录 TapePack 的实现要点与兼容性处理，方便贡献者理解「为什么代码是现在这样」。早期商业方案与验证报告不随仓库公开。

## 阶段概览

- **Phase 0（完成）**：自解压方案在真实 TapeKit 沙盒下验证通过；成本模型在 X Layer 主网校准（实测约 228 gas/字节，成本与字节数线性相关）。
- **Phase 1（本仓库）**：优化管线（esbuild bundle/minify、sharp 无损图片、永不变大）、`--single` 单文件模式、分链成本模型、链上 `inspect` / `diff`、MCP Server、网页版在线压缩站、引用图剪枝、档案分卷与大文件分片、分类型基准、真实框架应用兼容。

## 真实上链验证

- 2026-10-17，X Layer `tape://1.2.344.tape/`：多页示例站点 5 个文件链上 SHA-256 与产物逐字节一致，首页与 `page2.html` 在浏览器中直接打开正常。
- 增量更新（分层追加）在分叉链实测：改一页只传增量卷 + 入口约 3 KB（整站约 68 KB），上链后读回与本地逐文件一致。
- 加载提速在分叉链与沙盒中验证；公共 RPC 上的耗时与吞吐见 [BENCHMARK.md](BENCHMARK.md)「加载速度」。

## 产物形态

| 模式 | 文件 | 适用 |
|---|---|---|
| 单页（默认） | `index.html`（loader 引导段 ~3.5 KB；渲染段在档案内）+ 首屏卷 `g0.tpk`（gzip 文本）/ `g1.tpk`（存储，可选）+ 延后卷 `g2.tpk`（懒加载路由）/ `g3.tpk`（图片 / 媒体） | 单页站点 |
| 多页（自动） | `tpk-loader.js`（共享引导）+ 每个 HTML 页一个 ~350 B 入口 + 档案卷（内嵌首屏卷在 `tpk-base.js`） | 多页站点：每页 URL 可直达（有扩展名的路径不走 fallback） |
| `--single` | 单个 `index.html`（base64 内嵌档案） | fetch 链路意外时的逃生门 |

关键实现：`packages/core/src/assemble.mjs`（分卷 / 打包）、`loader-template.html`（loader）、`packages/web/src/app.js` 与 `deploy.js`（网页版）、`packages/core/src/deploy-plan.mjs`（calldata 计划）。

## 加载策略

- **首屏分卷**：图片 / 媒体与懒加载路由放进延后卷，首屏渲染不等它们；loader 先挂起这些引用，文件到了再补上。
- **首屏卷内嵌**：首屏卷合计 ≤ 16 KB 时以 base64 内嵌进入口（单页）或 `tpk-base.js`（多页），打开时少一次串行读链。
- 两项都要多花一点 gas，**按站点自动选**（`--strategy auto`，缺省）：多花的 gas 超过整站 5%、或不能让首屏更快就不开——几 KB 的小站省钱优先，图片多的站点加载优先（模拟读链下媒体站首屏 7.0 s → 1.3 s，只多约 0.1% gas）；`speed` 总是开，`gas` 都不开，结果页写明选了什么。
- **切片文件 / wasm 延后加载**：只经运行时 fetch 取用的 wasm、未被首屏引用的大媒体（含 > 7.8 MB 切片）进延后卷，且与懒加载 JS 分卷；loader 等分片所在卷到齐再拼回，`fetch` 原路径会等它。

## 增量更新

以链上现有档案为基准（`pack --base <站点名>`，网页版选好容器后自动进行），只把变化 / 新增的文件打成增量卷 `d<N>.tpk` / `d<N>s.tpk` / `d<N>l.tpk` / `d<N>m.tpk`，删除的路径写进卷内 `.tpk-del.txt`，旧卷原样保留；loader 按卷序合入、后者覆盖。读基准时只下载首屏文本卷，存储卷与延后卷按卷索引判断变化、不下载。过期内容超过一半或增量卷超过 8 个时自动整体重打（压实），再用 `diff` 以链上文件为粒度比对，只传变化的文件。

## 图片优化

- PNG：oxipng 无损重压（像素逐个不变），CLI 用 sharp、网页版用 @jsquash/oxipng。
- JPEG：可选有损压缩（mozjpeg 质量 78，默认关闭）；带拍摄方向或广色域配置文件（Display P3 / Adobe RGB）的跳过，sRGB 配置文件按三原色识别后放行。
- WebP：无损编码（VP8L）的原图无损重编码（可见像素逐个不变；完全透明像素底下的颜色值被清掉），`max` 档再试有损 q82，动图跳过。
- 编码器只在有图片时按需下载，进延后卷，首屏卷不变。网页版在真实 TapeKit 沙盒（不透明来源）里运行编码 Worker：Worker 必须是经典脚本从 blob 启动（模块 Worker 会被当成跨源拒绝），Emscripten 胶水要传 `locateFile`（blob 地址不能当 URL 基准）。

## JS 打包策略

一页有多个模块入口、或入口之间共享模块时**只压缩不打包**（各自打包会复制共享代码、分裂模块状态）；esbuild 输出 UTF-8；JS / CSS 压缩结果按 gzip 后大小取舍（已压缩过的 Vite 产物再 minify 原始字节略小、gzip 后反而大）。

## 真实站点兼容性

在现网站点上逐站对比原站与压缩站后处理的兼容问题（实现见 `packages/core/src/` 与 loader）：

1. **站点自带 CSP**（`<meta http-equiv="Content-Security-Policy">`）：loader 搬 `<head>` 时先扣下，脚本全部重建后放宽插回——各资源指令加 `blob:`（`'none'` 不动），其余限制保留；渲染段按需打包（`usesCsp`）。
2. **SRI / 哈希固定文件**：站点文本里出现某文件原始字节的 sha256/384/512 时保持原字节（`sri.mjs`，CLI 与网页版共用）；`<link>` 的 `integrity` 同 `<script>` 去掉。
3. **脚本执行顺序**：`<head>` 里的普通脚本在 `document.body` 为 null 时先跑，再放入 `<body>` 跑其中的普通脚本，`defer` 外链与模块脚本最后（defer 脚本常读文档后面的内联配置；Tailwind CDN 先见完整 body 时几次异步构建会互相覆盖）。
4. **`<html>` 属性**（`lang` / `class` / `data-theme` 等）照原页面。
5. **站点自己解析 HTML 片段再插入**（`DOMParser` / `setHTMLUnsafe` / `Document.parseHTMLUnsafe`）时同样改写资源地址。
6. **import map** 在换头之前注入（`<link rel="modulepreload">` 一进文档就解析模块，晚注入的映射规则会被浏览器丢弃 → 整站白屏）。
7. **晚注入时按浏览器进程报 `document.readyState`**（loading → interactive → complete，依次补发 readystatechange / DOMContentLoaded / load）。
8. 没写 `async` 的脚本设 `el.async = false`，模块按文档顺序执行。
9. 经典外链脚本的 `src` 读出站点下的虚拟地址（库按 `document.currentScript.src` 找旁边的资源）。
10. **HTML 压缩**：注释与 `<script>` 保护块按文档顺序一次扫描（注释里写的 `<script …>` 示例曾让保护块吞到后面真脚本的结尾）。

## 部署流水线

- 主钱包只确认两笔：给临时钱包充值（含服务费）、授权临时钱包写入 2 小时；临时钱包逐笔写入，全部写完后转服务费、余额退回。
- 写入两道保险：上传 / 退款前先等临时钱包在途交易落定（`waitIdle`，超时报「还有交易在排队」、不自动重试）；出过错之后逐笔发送。
- 钱包拒签不自动重试；节点抖动等临时错误自动从断点续传（最多 2 次，余额与授权都还在）。
- 读链复核：上传后逐文件核对链上 sha256 与本地一致；节点没同步完时提示稍后重新报价确认。

## 测试设施

- `test/*.test.mjs`：`node --test`，覆盖编解码、部署计划、分链成本、MCP 冒烟、剪枝、分卷、loader、增量、服务费、首屏、JPEG 元数据、命令行部署。
- `test/fixture-*`：多种示例站点（普通多页、Vite + React、Vite + Vue、大文件、延迟加载等）。
- `npm run sim`：沙盒模拟器，复用真实 TapeKit `frame.html`，双模式回归。
- `npm run check:sandbox`：无头 Chrome 回归（双模式渲染 + 懒加载路由 + Worker + 延后卷 + 基准各站）。
- `scripts/benchmark.mjs` / `gen-fixtures.mjs` / `loadtime.mjs`：体积 / 费用 / 加载耗时基准。
- `scripts/fork-cli-deploy-test.mjs`：分叉链上的命令行 / MCP 部署端到端测试。
