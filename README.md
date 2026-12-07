# TapePack

DeWEB（TapeOut 生态）链上前端压缩工具：把静态站点压成自解压产物，直接降低上链 Gas——**压缩比 ≈ 省钱比**。

[English](README.en.md) · [技术文档](docs/README.md)

- **原理**：网站逐字节存在链上（SiteRegistry，24 KB 分块合约代码），现有外壳没有解码约定 → TapePack 产物 = 极小 loader（用浏览器原生 `DecompressionStream` 解压）+ gzip 档案（`.tpk`），在**未修改**的 TapeKit 内核 / 查看器 / SW 网关下直接运行，站点和外壳都不用改代码。
- **三种用法**：网页版（拖入文件夹压缩 + 连接钱包上链）、命令行、MCP（交给 AI 编程工具）。
- **支持链**：BNB Smart Chain / X Layer / Base（同一套合约，费用模型分链计算，L2 另计 L1 数据费）。
- **许可证**：[MIT](LICENSE)。

## 特性

- **无损压缩**：HTML / JS / CSS 合并 + gzip / brotli 取舍，图片按类型无损重压（PNG 用 oxipng，WebP 无损重编码），文件基本不变大；`max` 档可选用有损 WebP。
- **引用图剪枝**：从 HTML / CSS / JS 引用图剔除 README、源码、孤儿资源；动态拼接的路径有兜底保护。
- **产物分卷**：文本 / 存储 / 首屏 / 延后卷分开，超过 8.4 MB 的文件自动切片，打开时在浏览器里拼回。
- **加载策略自动化**：首屏分卷 + 首屏卷内嵌，按站点体量自动选（小站优先省钱、图片多的站优先速度）。
- **增量更新**：以链上现有档案为基准，只传变化的文件打成增量卷；过期内容超过一半或增量卷超过 8 个时自动整体重打。
- **兼容真实站点**：CSP、SRI、脚本执行顺序、`<html>` 属性、import map、动态插入 HTML 等位置都有专门处理（见 [开发记录](docs/DEVELOPMENT.md)）。
- **上链不需要私钥**：由站点持有人用浏览器钱包确认两笔（给临时钱包充值、授权 2 小时），临时钱包逐笔写入，写完自动退款。

## 快速开始

需要 Node.js ≥ 20。

```bash
npm install          # 安装依赖（npm workspaces）
npm test             # 单元 / 集成测试：编解码、部署计划、分链成本、MCP、剪枝、分卷、loader、增量、服务费、首屏、加载策略、JPEG 元数据、命令行部署
npm run pack:fixture # 压缩示例站点 → test/out-fixture
npm run sim          # 沙盒模拟器（复用真实 TapeKit frame.html）
npm run check:sandbox # 沙盒回归（需要本机有无头 Chrome）
```

网页版：

```bash
npm run dev:web      # 本地开发（Vite，127.0.0.1:5173）
npm run build:web    # 构建 → packages/web/dist（上链用的就是这个目录）
```

## 命令行

源码直接运行（`packages/core/src/cli.mjs`）：

```bash
node packages/core/src/cli.mjs pack <站点目录> <产物目录> [--preset fast|balanced|max] [--single] [--strategy auto|speed|gas]
node packages/core/src/cli.mjs pack <站点目录> <产物目录> --base 1.2.344       # 增量：以链上现有档案为基准
node packages/core/src/cli.mjs pack <站点目录> <产物目录> --base-dir <上次产物> # 增量：以上次产物为基准
node packages/core/src/cli.mjs estimate <目录> --chain all                     # 三链费用对比
node packages/core/src/cli.mjs inspect <站点名|容器地址>                        # 盘点链上站点
node packages/core/src/cli.mjs diff <产物目录> --site <站点名|容器>             # 最小增量更新计划
node packages/core/src/cli.mjs plan <产物目录> --container 0x...              # 全量部署 calldata
node packages/core/src/cli.mjs deploy <站点目录> --site 1.2.344               # 打包 → 比对 → 报价 → 钱包授权 → 上链
node packages/core/src/cli.mjs refund --chain xlayer                           # 找回中断时留在临时钱包的余额
```

发布到 npm 后也可用 `npx -p @tapepack/core tapepack deploy ./dist --site 1.2.344`。详见 [packages/core/README.md](packages/core/README.md) 与 [docs/UPLOAD.md](docs/UPLOAD.md)。

## MCP（交给 AI 编程工具）

在 Claude Code、Cursor、Codex 等支持 MCP 的工具里加入：

```json
{ "mcpServers": { "tapepack": { "command": "npx", "args": ["-y", "@tapepack/mcp"] } } }
```

工具：

| 工具 | 作用 |
|---|---|
| `tapepack_compress` | 压缩并返回报告（支持增量基准） |
| `tapepack_estimate` | 估算 BNB / X Layer / Base 三链上链费用 |
| `tapepack_inspect` | 盘点链上站点的文件与当前 Gas |
| `tapepack_diff` | 生成最小增量更新计划（可直接发送的 calldata） |
| `tapepack_sites` | 按钱包地址列出持有的站点 |
| `tapepack_deploy` | 压缩并上链：先报价（增量 / 整体两种方案），确认后打开浏览器授权页 |
| `tapepack_deploy_status` | 查看部署进度与结果（花费、服务费、读链复核） |
| `tapepack_refund` | 找回临时钱包余额 |

部署流程不需要私钥：站点名由用户提供，浏览器只做钱包授权，上传在后台完成。仓库根的 `.mcp.json` 让在本项目里打开的 Claude Code 会话自动带上 tapepack MCP。详见 [packages/mcp/README.md](packages/mcp/README.md)。

## 网页版

`packages/web`（纯静态，全部在浏览器内完成；界面按 `design/` 设计稿实现）：拖入站点文件夹 / zip → 压缩前分析（剪枝可勾选保留、可选有损图片）→ 分阶段压缩 → 能省多少（三链费用）→「连接钱包上传」：选链与容器、交易计划、上传、完成，只传变化的文件。也可以输入已在链上的站点名 / 容器地址，读回链上文件估算节省并重新上传。

本地开发时可选配 WalletConnect projectId（手机钱包扫码用），在 `packages/web/.env.local` 写 `VITE_WC_PROJECT_ID=...`（参考 [packages/web/.env.example](packages/web/.env.example)）；不配置时只能用浏览器扩展钱包。

## 产物形态

| 模式 | 文件 | 适用 |
|---|---|---|
| 单页（默认） | `index.html`（loader 引导段 ~3.5 KB；渲染段在档案内）+ 首屏卷 `g0.tpk`（gzip 文本）/ `g1.tpk`（存储，可选）+ 延后卷 `g2.tpk`（懒加载路由）/ `g3.tpk`（图片 / 媒体） | 单页站点 |
| 多页（自动） | `tpk-loader.js`（共享引导）+ 每个 HTML 页一个 ~350 B 入口 + 档案卷（内嵌首屏卷在 `tpk-base.js`） | 多页站点：每页 URL 可直达 |
| `--single` | 单个 `index.html`（base64 内嵌档案） | fetch 链路不可用时的兜底 |

加载策略细节见 [docs/BENCHMARK.md](docs/BENCHMARK.md) 与 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)。

## 目录结构

```
packages/
  core/   @tapepack/core —— 压缩 / 分卷 / 剪枝 / 部署计划 / 链上读写 / 命令行（Node 与浏览器共用）
  mcp/    @tapepack/mcp  —— MCP Server（stdio），把 core 的能力暴露给 AI 编程工具
  web/    @tapepack/web  —— 网页版（纯静态，可整站部署到 DeWEB）
design/   界面设计稿（HTML）
docs/     技术文档（上链手册、基准、开发记录）
scripts/  基准 / 沙盒回归 / 分叉链端到端测试脚本
test/     测试与示例站点（fixture）
```

## 服务费说明

压缩、分析、估算全部免费。使用**官方部署流程**（网页版 / CLI / MCP 的 `deploy`）上链时，收取**本次上传节省的链上费用的 20%（封顶 $2）**；节省不到 $0.10 或取不到实时币价时不收。服务费只从省下的钱里收，并在「给临时钱包充值」那一笔里体现，全部文件写完后才转给收款地址，中断不收。自行发送 calldata（`plan` / `diff`）、或自行分叉改代码部署，不需要付这笔费用。

## 开发与测试

- 单元 / 集成测试：`npm test`（Node `node:test`，无外部服务依赖；涉及公共 RPC 的用例在网络不可达时自动跳过）。
- 沙盒回归：`npm run check:sandbox`（无头 Chrome，跑真实 TapeKit frame + 多类站点渲染）。
- 基准：`node scripts/gen-fixtures.mjs && node scripts/benchmark.mjs`，加载耗时 `node scripts/loadtime.mjs`。
- 分叉链端到端：`node scripts/fork-cli-deploy-test.mjs`（需要本地分叉链节点）。
- 开发记录与兼容性细节：[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)。

## 贡献

欢迎 Issue 与 PR。提交前请先看 [CONTRIBUTING.md](CONTRIBUTING.md)（开发环境、测试、提交规范、安全要求），并遵守 [行为准则](CODE_OF_CONDUCT.md)。安全漏洞请按 [SECURITY.md](SECURITY.md) 私下报告，不要公开提交 Issue。

## 相关项目

- [TapeOut / TapeKit](https://github.com/TapeOutProtocol/TapeKit) —— DeWEB 链上站点内核与网关（TapePack 产物在其未修改的内核下运行）
- [TAPs](https://github.com/TapeOutProtocol/TAPs) —— DeWEB 协议提案（TAP-10 定义访问层与消息层）
- [TapeCode](https://tapecode.ai) —— DeWEB 应用的安全升级 / 构建工具

## 许可证

[MIT](LICENSE) © 2026 thewho

第三方组件与字体许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
