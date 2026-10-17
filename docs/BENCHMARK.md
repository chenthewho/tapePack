# tapePack 分类型站点基准报告

> 2026-10-17 · balanced 预设（无损）为默认；media-lossy 为 max+WebP 有损对照。
> 复现：`node scripts/gen-fixtures.mjs && node scripts/benchmark.mjs`，预览 `npm run sim` 后开 `http://127.0.0.1:8124/preview.html?site=<名>`。

## 总表

| 站点 | 类型 | 输入 | 剪枝 | 产物 | 体积节省 | **gas 节省** | 卷/分片 |
|---|---|---|---|---|---|---|---|
| landing | 展示站（多页+SVG） | 12.2KB | -3 文件 | 9.2KB | 24.8% | **42.5%** | 1 卷 |
| spa | 单页应用（构建产物 JS/CSS/JSON/map） | 96.0KB | -1 | 21.0KB | 78.2% | **78.2%** | 1 卷 |
| media | 重媒体（噪点照片级图片） | 1.93MB | -1 | 940KB | 51.4% | **51.4%** | 2 卷 |
| media-lossy | 同上（max + WebP 有损对照） | 1.93MB | -1 | 798KB | 58.7% | **58.7%** | 2 卷 |
| tool | 工具站（Worker + 9MB wasm） | 9.45MB | -3 | 9.46MB | -0.1% | 0% | 3 卷 / 1 文件分片 |
| docs | 文档站（10 页 + 大量未引用源稿） | 100KB | -8 | 10.9KB | 89.2% | **89.2%** | 1 卷 |

要点：

- **文本为主的应用（SPA/文档站）收益最大**：78%~89%。文档站的剪枝把设计源稿、三个工程 md 全部剔除。
- **小文件多时费用收益 > 体积收益**：landing 只省 24.8% 字节但省 42.5% gas——14 个文件合并成 3 个，省掉了每文件的链上固定开销（路径/类型串、SHA 声明、调用开销）。
- **真实图片媒体可压**：无损档（PNG 重编码）51%；允许 WebP 有损再 +7 个百分点。噪点图是最坏情况，真实照片通常更高。
- **高熵二进制（随机/已压缩 wasm）不可压**：tool 站 -0.1%（档案头与 loader 抵消了剪枝收益）。但结构能力全部生效：9MB wasm 自动分片 2 段、存储组分 3 卷、全部 ≤8.4MB 平台上限。
- 所有站点的每卷均通过 roundtrip 字节校验、无文件变大校验、分片拼回校验。

## 逐站预览（真实 TapeKit 沙盒渲染）

| 站点 | 渲染 | 截图 |
|---|---|---|
| landing | 通过（Acme 展示，多页导航可用） | ![landing](benchmark-shots/landing.png) |
| spa | 通过（计算台运行，结果输出正常） | ![spa](benchmark-shots/spa.png) |
| media | 通过（14 图全部加载） | ![media](benchmark-shots/media.png) |
| media-lossy | 通过（视觉与无损档无明显差异，q82 WebP） | ![media-lossy](benchmark-shots/media-lossy.png) |
| tool | 页面渲染通过；**Worker 交互为已知限制**（见下） | ![tool](benchmark-shots/tool.png) |
| docs | 通过（10 页导航） | ![docs](benchmark-shots/docs.png) |

## 本轮基准暴露并修复的问题

1. **sharp 从未真正运行**（严重）：`await import('sharp')` 返回命名空间不可直接调用，此前被 try/catch 静默吞掉——图片优化在 Node 侧一直空转。修复为 `.default` 互操作后，media 站从 -0.4% 变为 **-51.4%**。
2. **晚注入场景 DOM 生命周期事件缺失**：预览沙盒/直开模式下文档早已 `complete`，站点脚本注册的 `DOMContentLoaded`/`load` 监听器永不触发（SPA 白屏）。loader 现在在此场景补发合成事件，正常加载流程不受影响。
3. **有损档候补逻辑缺陷**：旧逻辑只在原生重编码失败时才尝试 WebP，高熵图片全部漏过。改为多候选取最小（PNG 重编码 / mozjpeg / WebP 谁小用谁）。

## 已知限制（后续工作）

- **Worker 内的包内相对路径**：blob 模块里 `import.meta.url` 为 blob 地址，`new Worker(new URL(...))` 相对解析失败；即使建起 Worker，其内部的 `fetch('./x.wasm')` 也无法命中档案。计划：Worker 构造拦截 + 依赖资源以 `data:` 内联进 worker 源（或引导 esbuild worker 打包）。**当前建议**：把 Worker 依赖在构建期内联（esbuild `worker` 入口打包），或 Worker 逻辑退回主线程。
- loader 固定成本 ~7.3KB：对 landing 这类小站占比明显（目标 ≤3KB，手写压缩待做）。
- 单文件 >8.4MB 走分片，但整站仍受 32MB 内存量上限（loadSite）约束。

## 结论

tapePack 对「文本为主 + 常规图片」的站点（DeWEB 上绝大多数 TapeCode 生成应用）可稳定拿到 **50%~90% 的上链费用节省**；对高熵 wasm 型工具站不产生体积收益但保证平台合规（分片/分卷）。建议 Web UI 默认 balanced，引导用户在含照片时开启 max 档。
