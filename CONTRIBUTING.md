# 贡献指南

感谢你愿意参与 TapePack！这个项目把静态站点压缩后部署到 DeWEB（TapeOut 生态）链上，代码分三部分：

| 目录 | 说明 |
|---|---|
| `packages/core` | 压缩 / 分卷 / 剪枝 / 部署计划 / 链上读写 / 命令行（Node 与浏览器共用） |
| `packages/mcp` | MCP Server（stdio），把 core 暴露给 AI 编程工具 |
| `packages/web` | 网页版（纯静态，可整站部署到 DeWEB） |

## 开发环境

- Node.js ≥ 20（见 `.nvmrc`）
- 建议先跑通：

```bash
npm install
npm test              # 单元 / 集成测试
npm run build:web     # 网页版构建（产物在 packages/web/dist）
```

可选：`npm run sim`（沙盒模拟器）、`npm run check:sandbox`（需要本机有无头 Chrome）、`node scripts/fork-cli-deploy-test.mjs`（需要本地分叉链节点）。

## 提 PR 之前

1. **先开 issue 讨论**：较大的改动（新预设、产物格式、部署流程、服务费逻辑、UI 重构）请先开 issue 说明动机，避免白做。
2. `npm test` 必须通过；涉及网页版的改动再跑 `npm run build:web`。
3. 新增功能请附测试；涉及公共 RPC / 网络的测试要能在断网时自动跳过（参考现有 `test/*.test.mjs`）。
4. **不要提交**：`node_modules/`、`packages/web/dist/`、`test/out-*`、本地 `.env.local`、日志、构建产物、编辑器配置。
5. **不要引入**：使用统计 / 埋点 / 第三方请求，硬编码的密钥或私钥，以及任何会把用户文件发到服务器的逻辑——TapePack 默认不收集任何数据。
6. 中文注释与文档保持现有风格；符号命名用英文。

## 提交信息

沿用仓库现有风格：`类型(范围): 中文描述`，类型用 `feat` / `fix` / `docs` / `chore` / `refactor` / `test` / `perf`。例如：

```
fix(loader): 外链脚本加载失败不再中断整条脚本链
docs(web): 更新日志 1.5.0
feat(mcp): 报价给出增量 / 整体两种方案让用户选
```

## 代码风格

- ESM（`type: module`），2 空格缩进，单引号，语句结尾分号。
- `packages/core` 里的模块要同时能在 Node 和浏览器里跑，避免引入 Node 专有 API；确需区分时用传入的依赖（如 `gunzip`、`fetchImpl`）。
- 改动部署 / 钱包 / 服务费相关代码时，务必保持「不需要私钥、钱包只授权、余额自动退回」这一安全模型。

## 安全

发现安全问题请按 [SECURITY.md](SECURITY.md) 私下报告，不要公开 Issue。

## 行为准则

参与本项目即表示同意遵守 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)。

---

# Contributing (English)

TapePack compresses static sites and deploys them on-chain to DeWEB (TapeOut ecosystem). See the table above for the three packages.

- Node.js ≥ 20. Run `npm install && npm test`; for web changes also run `npm run build:web`.
- Open an issue first for sizable changes (presets, artifact format, deploy flow, service fee logic, UI reworks).
- Add tests for new features; network/RPC-dependent tests must skip gracefully when offline.
- Do not commit build artifacts (`packages/web/dist`, `test/out-*`), local `.env.local`, logs or editor config.
- Do not add analytics/telemetry, third-party requests, hardcoded secrets, or anything that sends user files to a server — TapePack collects no data.
- Commit style: `type(scope): description`, types `feat`/`fix`/`docs`/`chore`/`refactor`/`test`/`perf`.
- Security issues: report privately per [SECURITY.md](SECURITY.md); follow the [Code of Conduct](CODE_OF_CONDUCT.md).
