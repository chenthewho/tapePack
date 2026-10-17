# 直接上链（网页版「上传到链上」）

压缩完成后在同一页面上链，流程与 TapeCode 一致：**选链 → 连接钱包 → 选择容器 → 选择项目 → 上传**。实现：`packages/core/src/onchain.mjs`（浏览器 / Node 共用），界面 `packages/web/src/upload.js`、`wallet.js`。

## 流程

| 步骤 | 做什么 | 主钱包签名 |
|---|---|---|
| 选链 | X Layer / BNB Chain / Base | — |
| 连接钱包 | 浏览器扩展（EIP-6963 多钱包 + `window.ethereum` / `okxwallet`）或 WalletConnect 扫码（手机钱包） | 连接授权 |
| 选择容器 | 自动列出钱包在该链持有的电路容器，显示「已公开，有效期至 …」/「未公开」/「未开通」；也可手动输入站点名 | — |
| 选择项目 | 当前压缩结果；与链上逐文件比对（大小 + SHA-256），只传变化的文件，显示「N 个文件 · 约 X OKB」 | — |
| 上传 | ①给临时钱包充值 ②授权临时钱包写入 24 小时 ③临时钱包逐笔写入 ④余额退回、删除钥匙 ⑤读链复核 | ①② 共两笔 |

## 操作员模式（与 TapeCode 相同）

- **临时钱包**：浏览器内随机生成，钥匙存 `localStorage`（`tapepack:op:<chainId>`），退款成功后删除。关页面中断时余额留在临时钱包，下次打开会提示「退回到我的钱包」。
- **充值额** = 计划费用 × 1.3 + 退款手续费 + 缓冲（X Layer 0.001 OKB，与 TapeCode 相同；BNB 0.0002、Base 0.00003）。实际 gas 超出时会请求补充一次。
- **授权**：`SiteRegistry.setOperator(容器, 临时钱包, 86400)`；临时钱包已可编辑且剩余有效期 > 2 小时则不重复授权。
- **退款**：`余额 − (21000 × gasPrice + 2 × L1 费)` 转回主钱包（legacy 交易，X Layer / BNB 可清零）；不够付手续费则直接删钥匙。
- **权限边界**（链上实测）：操作员只能写/删本容器的网站文件；不能给自己续期、不能转授他人、碰不到 NFT 与资产。上传完成后可点「撤销临时钱包授权」立即收回（`setOperator(容器, 0, 0)`）。

与 TapeCode 的差异：每次上传只请求一次授权（TapeCode 实测会按文件重复授权）；多了「撤销授权」与「找回余额」入口。

## 增量更新

容器里已有 TapePack 档案时，选好容器后自动从链上读出 loader 入口里的卷表与文本卷（`onchain.fetchBase`，96KB 分段并发读取，按 fileInfo 校验 SHA-256）。存储卷（图片 / wasm 等大卷）**不下载**：每层文本卷首卷里有存储卷索引 `.tpk-index.json`（路径、大小、SHA-256 前 128 位），据此判断变化（分叉链实测基准读取 4.4KB，免下载 60KB 存储卷）；索引功能之前打的旧档案退回整卷下载。以它为基准重新组装（`incremental.planDelta`）：只把变化 / 新增的文件打成增量卷，旧卷以「保留」标记沿用（不重传，上传计划 / diff 也不会把它当多余文件删除），计划里显示「增量更新：站点里 N 个文件有变化，打成增量卷 dK」。超过压实阈值（过期内容 > 50% 或增量卷 > 8 个）时改为整体重打，旧增量卷出现在「链上多余文件」里可勾选删除。单文件模式（档案内嵌）不做增量。

## 容器发现

处理器合约不支持枚举持有者的 token，做法（全部走 Multicall3，每批 400 个调用）：

1. `factory.cpuCount()` + `cpuAt(i)` 得到处理器表（只增不改，缓存在本地）；
2. 全部处理器 `balanceOf(钱包)`；
3. 有余额的处理器上，在 `1..nextId()` 批量 `ownerOf`（`nextId()` = 已铸造数量 = 最大编号，三链实测）；
4. `opener.accountOf` 得容器，`isOpened` 得开通状态；`DomainBinding.isLive / isContainerLive / paidUntil / containerPaidUntil` 得公开状态与有效期（与 TapeKit 内核判定一致）。

X Layer 主网实测约 2 秒。结果按钱包缓存，下次连接立即显示、后台刷新。

## 测试

- 离线：`npm test`（选择器与主网合约一致、链配置、钥匙存取）。
- 分叉链端到端（不发真实交易）：起一个分叉 X Layer 的 Hardhat 节点（见 `scripts/fork-upload-test.mjs` 头部注释），运行 `node scripts/fork-upload-test.mjs`。覆盖：充值→授权→写入（含多块文件）→退款→复核、二次上传零调用、中途取消照常退款、多块文件写一半后下次能识别并重传、残留余额找回。
- 网页联调：本机页面可用 `?rpc=http://127.0.0.1:8547` 让读链指向分叉节点（仅 localhost 生效）。

## WalletConnect

手机钱包（币安钱包 App、OKX、MetaMask 等）经 **Reown AppKit 1.8.24 + ethers 适配器**（WalletConnect 2.23.7）连接——与 TapeCode 线上同款配置（三条链、推荐钱包顺序、关闭邮箱/社交登录），点「WalletConnect 扫码 / 更多钱包」弹出 AppKit 窗口，可选「Binance Wallet」得到币安专用二维码。曾用底层 `@walletconnect/ethereum-provider` 自绘二维码，币安 App 扫码后停在「正在配对」，故改为与 TapeCode 一致。

需要 projectId（在 dashboard.reown.com 免费创建项目获得）：本地写 `packages/web/.env.local` 的 `VITE_WC_PROJECT_ID`（已加入 .gitignore），或页面首次点击时填写（只存在本浏览器）。`localhost` 无需加白名单；正式部署时在 Reown 后台把站点域名加入白名单（约 15 分钟生效）。

### 待验证（2026-10-17）

在 `http://localhost` 下用币安钱包 App 扫码：中继已接受会话提议（`wc_proposeSession` → true），但 App 一直停在「WalletConnect 正在配对…」；换成与 TapeCode 完全同款的 AppKit 后现象不变。剩余差异只有**来源域名**（TapeCode 为 https 正式域名）与 projectId。推测币安 App 对 localhost / 未验证域名不响应。

**部署到 https 正式域名后再测**：
1. 在 Reown 后台把正式域名加入项目 allowlist（让 Verify 判定为已验证，约 15 分钟生效）；
2. 用币安 App 扫码连接，验证「充值 + 授权」两笔确认与上传全流程；
3. 若仍停在配对，再对比 projectId（可临时在页面里换一个 Reown 项目）。

在此之前，本地联调用浏览器扩展钱包或分叉链测试（见上文「测试」）；手机钱包用户可用「去 TapeCode 上链」。
