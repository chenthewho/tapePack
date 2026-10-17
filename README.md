# TapePack

DeWEB（TapeOut 生态）链上前端压缩工具：把静态站点压缩为自解压产物，直接降低上链 Gas——**压缩比 ≈ 省钱比**（实测 ~228 gas/字节，成本与字节数线性）。

- 方案：[PROPOSAL.md](PROPOSAL.md) · Phase 0 验证报告：[PHASE0-REPORT.md](PHASE0-REPORT.md)（GO） · TapeCode 对接：[docs/TAPECODE.md](docs/TAPECODE.md)
- 原理：网站逐字节存于 SiteRegistry（24KB 分块合约代码），现有外壳无解码约定 → TapePack 产物 = 极小 loader（原生 `DecompressionStream` 解压）+ gzip 档案（`.tpk`），在**未修改**的 TapeKit 内核/查看器/SW 网关下直接运行。
- 支持链：BNB Smart Chain / X Layer / Base（同源合约，费用模型按链区分，含 L2 L1 数据费）。

## 快速开始

```bash
npm install
npm test                                   # 35/35（tpk 编解码 / 部署计划 / 分链成本 / MCP 冒烟 / 剪枝 / 分卷 / loader）
npm run pack:fixture                       # 压缩示例站点 → test/out-fixture
npm run sim                                # 沙盒模拟器（复用真实 TapeKit frame.html）双模式 13/13
```

CLI（`packages/core/src/cli.mjs`）：

```bash
node packages/core/src/cli.mjs pack <站点目录> <产物目录> [--preset fast|balanced|max] [--single]
node packages/core/src/cli.mjs estimate <目录> --chain all          # 三链费用对比（实时 gasPrice + L1 数据费）
node packages/core/src/cli.mjs inspect <名字|容器地址>               # 盘点链上站点
node packages/core/src/cli.mjs diff <产物目录> --site <名字|容器>     # 最小增量更新计划
node packages/core/src/cli.mjs plan <产物目录> --container 0x...      # 全量部署 calldata（钱包签名用）
```

## 网页版：压缩 + 直接上链

`packages/web`（纯静态，浏览器内完成）：拖入站点 zip → 压缩 → 「上传到链上」：选链、连接钱包（扩展 / WalletConnect 扫码）、自动列出你的电路容器、只传变化的文件。上链采用与 TapeCode 相同的操作员模式，主钱包只需确认两笔。详见 [docs/UPLOAD.md](docs/UPLOAD.md)。

## MCP（面向 TapeCode 等 AI 构建器）

```json
{ "mcpServers": { "tapepack": { "command": "npx", "args": ["-y", "@tapepack/mcp"] } } }
```

工具：`tapepack_compress`（压缩+报告）、`tapepack_estimate`（三链费用）、`tapepack_inspect`（链上盘点）、`tapepack_diff`（增量计划，含可直接发送的 calldata）。不持有密钥。

## 产物形态

| 模式 | 文件 | 适用 |
|---|---|---|
| 双文件（默认） | `index.html`（loader 引导段 ~3KB；渲染段在档案内）+ `g0.tpk`（gzip 文本组）+ `g1.tpk`（存储组，可选） | 单页站点 |
| 多页（自动） | `tpk-loader.js`（共享引导）+ 每个 HTML 页一个 ~200B 入口 + 档案组 | 多页站点：每页 URL 可直达（有扩展名的路径不走 fallback） |
| `--single` | 单个 `index.html`（base64 内嵌档案） | fetch 链路意外时的逃生门 |

更新用 `diff`：以链上文件为粒度做内容寻址比对，只重传变更的组。

## 阶段状态

- **Phase 0**（完成）：真实沙盒 13/13、成本模型主网校准（228.4 gas/字节实测）
- **Phase 1**（本仓库当前）：优化管线（esbuild bundle/minify、sharp 无损图片、永不变大）、`--single`、分链成本、链上 inspect/diff、MCP Server
- 已完成（Phase 1 后续）：Web 在线压缩站、引用图剪枝、档案分卷 + 大文件分片、分类型基准（[docs/BENCHMARK.md](docs/BENCHMARK.md)）、Web Worker / `import.meta.url` 支持（按需打包）、loader 瘦身（index.html ≤3KB）、真实框架应用兼容（Vite + React 懒加载路由，见 BENCHMARK）
- 真实上链（2026-10-17，X Layer `tape://1.2.344.tape/`）：多页示例站点 5 个文件链上 SHA-256 与产物逐字节一致，首页与 `page2.html` 在浏览器中直接打开正常
- 待办：网页版部署到 https 域名后的 WalletConnect 真机验证（见 [docs/UPLOAD.md](docs/UPLOAD.md)「待验证」）、更多真实应用 / 框架兼容、增量更新（文本档案按稳定度分卷）、zopfli / 字体子集化
