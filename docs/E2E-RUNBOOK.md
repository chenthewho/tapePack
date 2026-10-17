# E2E 上链操作手册（X Layer）

> 目标：把 tapePack 测试站点真实部署到 X Layer 容器，解锁浏览器扩展 / SW 网关真机回归。
> 全程钱包签名，tapePack 不接触私钥。预计总费用 < 0.001 OKB（gas 0.02 gwei 量级）。

## 你需要准备

1. **X Layer 容器**：一个已开通（`payments.paid`）的电路容器，且签名钱包是它的持有人（或 operator）。
2. **浏览器钱包**（OKX / MetaMask 等任意 EVM 钱包），里面持有该容器对应的电路 NFT。
3. 把容器地址（`0x...`）告诉我；如果容器绑定过站点名（`1.2.344` 形态）也一并给我。

## 我来生成部署页

拿到容器地址后，我会执行：

```bash
npm run pack:fixture        # 产物：index.html + g0.tpk + g1.tpk（~19.6KB）
node packages/core/src/cli.mjs deploy-page test/out-fixture \
  --container 0x<你的容器> --chain xlayer --site <站点名>
# → test/out-fixture/deploy.html（自包含，所有交易已预编码）
```

把 `deploy.html` 发给你（或你本地 `npm i` 后自行生成）。

## 你执行部署（约 2 分钟）

1. 运行 `node packages/core/src/cli.mjs serve-deploy test/out-fixture`，在**装有钱包扩展的浏览器**里打开 http://localhost:8130/（钱包扩展默认不注入 `file://` 页面；Claude 应用内置浏览器没有扩展）。页面支持 EIP-6963，多钱包并存时可下拉选择。
2. 点 **「1. 连接钱包并切到 X Layer」**——钱包会请求授权并自动切链（没加过 X Layer 会提示添加）。
3. 点 **「2. 全部部署（逐笔签名）」**——共 4 笔交易（3 个 putFile + 1 个 setFallback），逐笔确认。**中途断了没关系**：进度记在页面 localStorage，重开页面再点一次，已完成的笔自动跳过。
4. 点 **「3. 读链复核」**——逐文件比对链上 SHA-256，全部通过即部署完成。

## 部署后验证（我来做）

```bash
node packages/core/src/cli.mjs inspect <站点名>          # 链上清单：4 文件、~19.6KB
node packages/core/src/cli.mjs diff test/out-fixture --site <站点名>   # 应报 same=3/4（setFallback 属常规调用）
```

真机回归（需要你配合各装一次）：

| 外壳 | 方式 | 验证点 |
|---|---|---|
| 查看器 | 打开 TapeKit 查看器（viewer），输入站点名 | 沙盒渲染、解压、13 项行为 |
| 浏览器扩展 | 装 TapeKit 扩展，地址栏 `tape://<站点名>.tape/` | 直读链渲染 |
| SW 网关 | 经网关域名访问 | 真域名模式：fetch、路由 |

## 常见问题

- **交易回滚**：钱包不是该容器持有人（或容器未开通付费）。用 `tapepack inspect` 看 holder 字段核对。
- **页面取不到费用**：不影响部署，交易费由钱包 RPC 计算。
- **想发 BNB / Base**：`--chain bnb` / `--chain base`，同一页面流程（注意 BNB 网络叫「BNB Smart Chain」，MetaMask 已内置）。
