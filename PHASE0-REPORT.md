# Phase 0 验证报告（go/no-go）

> 2026-10-16 · tapePack v0.0.1-spike
> 结论：**GO** —— 自解压（self-extracting）方案在真实 TapeKit 沙盒下全项验证通过，成本模型与主网实测吻合（误差 < 5%）。

---

## 1. 验证方法

不花一分钱 gas、不上主网，做到与真实环境等价的验证：

- **沙盒复用**：直接使用 TapeKit 仓库中**未修改**的 `viewer/frame.html`（`sandbox="allow-scripts"` 不透明来源 + 真实 CSP），以查看器同款协议（`hp-render` / `hp-need`）供文件，本地模拟预览外壳；
- **裸模式对照**：同一产物经普通 HTTP 直开，验证 SW 网关真域名模式下的机制（fetch/相对路径）；
- **主网只读校准**：公共节点 `eth_getLogs` 抓 SiteRegistry 近 8000 块的 `FileSet` 事件（53 条，来自一个真实容器），逐笔取回执，实测 gas/字节；
- **回归测试**：`npm test` —— .tpk 编解码 roundtrip（含全字节值、空文件、非 ASCII 路径、篡改/截断/越界拒绝）与部署计划 calldata 的 ABI roundtrip 共 9/9 通过。

## 2. 沙盒验证清单（13/13 通过）

测试站点：12 文件 / 82.5KB（含 80KB 高冗余 JS、SVG/PNG/二进制、CSS `@import` 链、模块脚本、多页）。
tapePack 产物：3 文件 / 22.9KB（**-72.2%**）。

| # | 验证项 | 结果 |
|---|---|---|
| 1 | `DecompressionStream('gzip')` 在沙盒 CSP（`default-src 'none'`）下可用 | PASS |
| 2 | blob: 模块脚本执行（含顶层 await） | PASS |
| 3 | 档案文件经 `fetch` → 沙盒垫片 `hp-need` → 外壳供字节 | PASS |
| 4 | 包内 `fetch` 改写：`data.json`、`img/blob.bin` 由 loader 直接应答，**未**打到外壳（needs 里只有两个 .tpk） | PASS |
| 5 | 存储组（不压缩的 jpeg/png/woff2 桶）完整读出（256/256 字节） | PASS |
| 6 | CSS 生效：`<link>` → blob，`@import` 递归改写，`url()` → blob | PASS |
| 7 | SVG 图片渲染（naturalWidth=12） | PASS |
| 8 | PNG（存储组）渲染（naturalWidth=1） | PASS |
| 9 | 内联经典脚本按序执行（模块脚本之前） | PASS |
| 10 | 标题采用源站 `<title>` | PASS |
| 11 | 沙盒隔离不被破坏：`localStorage` 阻断、父页面不可访问 | PASS |
| 12 | 零 CSP 违规上报、零离链引用（满足「100% on-chain」徽标条件，SPEC §8） | PASS |
| 13 | 站内导航不离开沙盒（link 交给外壳） | PASS |

裸模式（真域名等价）：12 项应用断言全过（storage/parent 为可访问属预期，非沙盒）。

**过程发现的真问题（已修复）**：
1. gzip 组外层是 gzip 流，loader 的 `TPK1` 魔数校验必须在解压之后做（初版在解压前，导致整站拒绝加载）；
2. `<link>` 指向的 CSS 文件内容必须递归改写（`@import`、`url()`），只改内联 `<style>` 不够——初版 `rgb(1,2,3)` 未生效即此因；
3. 应用运行时 `fetch` 必须由 loader 接管：否则包内文件的相对请求会被外壳垫片转发去读链上不存在的路径。

## 3. 主网成本校准（真实回执）

- 样本：15 笔 `putFile`/`appendChunk` 交易（近 8000 块，单一容器发布 53 文件的真实站点）
- **实测：220.4 ~ 262.7 gas/输入字节，平均 228.4**
- 模型（200 代码存储 + 16 calldata + 每块 32K + 每调用 ~45K）预测大块 ≈ 220.4/byte —— **与实测完全一致**；小文件因固定开销摊薄略高，符合预期
- 当前 BSC gasPrice = **0.05 gwei**（2026-10 实测）

| gasPrice | 每 MB 上链成本（BNB=$600） | 说明 |
|---|---|---|
| 0.05 gwei（当前） | ≈ **$6.9** | BSC Maxwell 后常态 |
| 0.1 gwei | ≈ $13.7 | |
| 1 gwei（高峰） | ≈ $137 | 压缩收益按比例放大 |

fixture 实例：82.5KB 直接上链 ≈ $0.57 → tapePack 后 ≈ $0.16（**省 72%**，当前价）。

> 结论：**成本与字节数线性，压缩比 ≈ 省钱比**，方案的经济模型成立。注意生态已多链化（BNB / X Layer / Base 同源码部署，X Layer 与 Base 的 gas 显著更便宜），tapePack 链无关，成本模型只需换 gasPrice/币价参数。

## 4. 默认模式决策

**双文件模式（`index.html` loader + `g0.tpk` 文本组 + 可选 `g1.tpk` 存储组）定为默认**：
- fetch → hp-need 链路在真实沙盒验证通过，无需内嵌档案；
- `--single` 单文件内嵌模式保留为逃生门（Phase 1 实现内嵌编码），用于 fetch 链路意外的外壳。

## 5. 未验证项与风险（移交 Phase 1）

| 项 | 状态 | 计划 |
|---|---|---|
| 浏览器扩展 / SW 网关真机 E2E | 需要已上链站点 | Phase 1 发布一个微型 tapePack 站后回归 |
| 真实容器上链部署 E2E | 需要持有者钱包 + 微额 gas（当前价 <$0.2） | Phase 1 用测试容器走一遍 deploy-plan |
| loader 体积 | 当前 9.7KB（可读版） | Phase 1 模板压缩至 ≤3KB；对大站可忽略，对小站占比偏高 |
| XHR 改写 | 未做（现代应用罕见） | 按需补 |
| `appendChunk` 之外的写路径（removeFile 更新流） | calldata 已实现未实测 | 随部署 E2E |
| 多 import map 兼容 | 已绕开（单文件 bundle，不注入 import map） | 保持；esbuild `inlineDynamicImports` 是打包默认 |

## 6. 下一步（Phase 1 摘要）

1. 内核接 esbuild（JS/CSS minify + 单文件 bundle）、zopfli（WASM）、图片/字体优化管线；
2. loader 模板压缩（≤3KB）与 `--single` 内嵌模式；
3. CLI `deploy`（钱包签名）与链上 diff 增量更新；
4. 微型站点真实上链 + 扩展/SW 网关回归；
5. Web 在线压缩站与 MCP Server。

## 附：复现

```bash
npm test                                   # 9/9
npm run pack:fixture                       # 打包 fixture → test/out-fixture
npm run sim                                # http://127.0.0.1:8124/sim.html（沙盒 13/13）
node scripts/calibrate-mainnet.mjs --blocks 8000 --samples 15   # 主网只读校准
```
