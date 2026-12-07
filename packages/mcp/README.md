# @tapepack/mcp

TapePack 的 MCP Server（stdio）。它让 Claude Code、Cursor、TapeCode 等 AI 构建器能够压缩静态站点、估算费用，并把站点部署到 DeWEB 链上（BNB Smart Chain、X Layer、Base）。需要 Node ≥ 20。

```json
{
  "mcpServers": {
    "tapepack": {
      "command": "npx",
      "args": ["-y", "@tapepack/mcp"]
    }
  }
}
```

Claude Code 里也可以这样添加（或在项目根目录放一个同样内容的 `.mcp.json`，在该项目里开的会话都会带上）：

```bash
claude mcp add tapepack -s user -- npx -y @tapepack/mcp
```

部署不需要私钥：充值和授权都由持有人在浏览器钱包里确认。

## 工具

| 工具 | 作用 |
|---|---|
| `tapepack_compress` | 压缩站点目录，返回体积和费用报告；支持增量（`baseSite` / `baseDir`） |
| `tapepack_estimate` | 估算三链上链费用 |
| `tapepack_inspect` | 盘点链上站点 |
| `tapepack_diff` | 对比本地产物和链上现状，产出最小更新 calldata；给 `srcDir` 时附服务费和 `serviceFeeCall` |
| `tapepack_sites` | 用户不记得站点名时：给钱包地址，列出它在三条链上持有的站点（状态、能否写入），在对话里让用户挑 |
| `tapepack_deploy` | 压缩并上链。不带 `confirm` 只报价、不花钱：链上已有档案时给出「增量上传 / 整体重传」两种方案（上传量、链上费用、服务费、合计）和推荐理由；用户选定后以 `confirm: true`、`mode` 开始：返回临时钱包地址和授权页地址并打开浏览器，在后台进行 |
| `tapepack_deploy_status` | 查看部署进度：`waiting-wallet`（等钱包确认）、`uploading`、`done`、`failed` |
| `tapepack_refund` | 退回上次中断留在临时钱包（`~/.tapepack/`）的余额 |

## 部署流程与服务费

`tapepack_deploy` 和命令行 `tapepack deploy`、网页版走同一套流程：

0. 站点名必须由用户提供或确认（agent 不会凭记忆猜；不记得就用 `tapepack_sites` 按钱包地址列出来选）；要上链的是构建产物（如 `dist/`），需要构建的项目先构建。这些要求随 MCP 的 instructions 下发给 agent。
1. 报价在对话里展示（增量 / 整体两种方案让用户选），用户同意后本机生成临时钱包，在浏览器打开本机授权页。**浏览器只做钱包授权**：页面列出要授权的临时钱包地址、充值金额和其中的服务费。
2. 持有人用浏览器钱包连接，确认两笔：给临时钱包充值（含服务费），授权它写入 2 小时。
3. 拿到授权后，临时钱包在后台逐笔写入，只传变化的文件；进度用 `tapepack_deploy_status` 查，`message` 是可以直接在对话里转告用户的一句话。
4. 全部写完后转服务费，剩余余额退回持有人，读链复核。钱包拒签则中止，余额不动。

服务费 = 本次节省额 × 20%，封顶 $2。节省额不到 $0.10、取不到实时币价、或部署中断时都不收。

可选环境变量：
- `TAPEPACK_PRIVATE_KEY`：只给没有浏览器的 CI 用，设了就改用这个私钥直接签名、等到完成。
- `TAPEPACK_RPC`：自备节点。
- `TAPEPACK_HOME`：临时钱包钥匙目录，缺省 `~/.tapepack`。
- `NODE_USE_ENV_PROXY=1`：在需要代理的网络里使用。
