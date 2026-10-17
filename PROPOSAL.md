# TapePack — DeWEB 链上前端压缩工具方案

> 版本：v0.1（2026-10-16）
> 定位：为 TapeOut DeWEB 生态提供「网站在线压缩 + MCP 工具调用」的前端压缩工具，直接降低前端上链 Gas 费用，让更复杂的 DeWEB 应用可负担。

---

## 1. 背景与问题定义

### 1.1 生态现状

- **TapeOut** 是把「流片」概念搬到区块链的协议（原生代币 BEM）。其 DeWEB 子协议允许把**网站/DApp 的整套前端**写进链上的 TapeOut Circuit Container，用户通过 `tape://` 直接读链访问，不需要域名、DNS、服务器，访问端零门槛（无钱包、无签名、无付费）。
- 网站文件（HTML/JS/CSS/图片/字体等）**逐字节完整存储在 BNB Smart Chain 主网**的 `SiteRegistry` 合约中（地址 `0x7a57dF...97`），以 24,000 字节为一分块、以每个分块合约的**合约代码**形式存放，读取时逐块拼接并做 SHA-256 校验。
- **TapeCode.ai**（生态内的 AI 应用生成器，"10 分钟发布你的商业应用"）和 HashPort（前端上链网关）负责生成和部署，应用最终运行在 DeWEB 上。

### 1.2 关键链上约束（来自 tape:// On-Chain Website Specification v0.2）

| 约束 | 值 | 对压缩工具的含义 |
|---|---|---|
| 单分块大小 | `CHUNK_MAX = 24,000 B`（`putFile` 首块 / `appendChunk` 续块） | 每字节都成为合约代码，按字节计费 |
| 单文件上限 | 350 块 = **8.4 MB** | 单个打包文件超限时需分卷 |
| 整站上限 | `loadSite()` 一次性全量加载 ≤ **32 MB / 2000 文件** | 压缩后整站必须远小于此值 |
| 完整性校验 | 存储字节原样 SHA-256 必须等于链上声明值 | 任何字节变换都要最终可还原 |
| 服务方式 | 原样字节 + 声明的 `contentType`（无 `Content-Encoding` 概念） | **现有 shell 不会解压任何东西** |
| 文件读写 | `putFile` 整文件替换，`appendChunk` 追加，`removeFile` 删除 | 增量更新 = 以"文件"为最小粒度 |
| 访问模式 | 预览沙盒（iframe，CSP 允许 blob:/data:）；SW 网关（https 域名，History 路由可用） | 解压逻辑必须在站点自身代码里完成 |

### 1.3 费用模型（压缩工具的 ROI 基础）

文件字节作为合约代码存储，成本近似：

```
gas ≈ bytes × (200 代码存储 + ~16 calldata) + chunks × 32K(创建) + calls × ~50K(调用开销)
    ≈ 220 gas / 字节（全包）
费用/MB ≈ 220M gas × gasPrice × BNB价格
```

| gasPrice | BNB=$600 时每 MB 上链成本 | 每省 1 KB 的价值 |
|---|---|---|
| 1 gwei | ≈ $132 | ≈ $0.13 |
| 0.1 gwei | ≈ $13 | ≈ $0.013 |

（Phase 0 将用真实交易回执校准此模型。）

**结论：在当前规范下，上链成本与字节数近似线性，压缩比直接等于省钱比。** 一个典型 2~3 MB 的前端应用，压缩 4 倍即节省 75% 费用；同等预算可支撑 4 倍复杂度的应用——这正是"支持构建更复杂 DeWEB 应用"的实现路径。

### 1.4 机会窗口

- SPEC v0.2 和现有内核（TapeKit）、查看器、扩展、SW 网关**均无任何压缩/解码约定**；TAPs 提案库（TAP-01~13）中也没有压缩相关提案。
- 这意味着：a) 现在做一个"站点自解压"工具可立即落地，不依赖协议改动；b) 未来可向 TAPs 提"原生压缩编码"标准提案（见 §9 Phase 4），TapePack 格式可平滑迁移。

---

## 2. 目标与非目标

**目标（v1）**

1. 任意静态站点（zip 目录）→ 压缩优化 → 产出可直接上链部署的文件集 + 费用报告。
2. 三种使用形态共用一个压缩内核：
   - **在线网站**：浏览器内完成压缩（纯静态 SPA，无后端），支持费用估算与钱包直签上链；
   - **MCP Server**：供 TapeCode 等 AI 构建器在"生成→压缩→上链"流水线中自动调用；
   - **CLI**：本地 / CI 使用，产出物与网站完全一致。
3. 对现有生态**零侵入**：产物在当前 TapeKit 内核、查看器、SW 网关下可直接运行，不要求任何 shell 升级。
4. 典型应用实现 **3~5× 体积缩减**（文本类资产 5~7×）。

**非目标（v1）**

- 不修改 TapeOut 协议 / SiteRegistry / 内核（仅作为后续 TAP 提案推进）；
- 不做有损音视频转码（仅做元数据清理与提示）；
- 不做需要后端的服务（v1 全链路客户端化；服务端模式仅作为大站点的可选逃生门）；
- 不托管用户密钥（MCP 默认无钥，签名交给用户钱包 / CI 侧注入）。

---

## 3. 核心思路：自解压（Self-Extracting）前端

### 3.1 关键洞察

规范没有解码约定、shell 只做"原样字节 + SHA-256 校验 + contentType 服务"。因此**解压必须发生在站点自己的代码里**——即"loader + 压缩档案"模式：入口 `index.html` 是一个极小的加载器，真实站点全部内容打进一个压缩档案文件，运行时解压还原。

```
上链前（原始站点）                    上链后（TapePack 产物）
├─ index.html        2 KB            ├─ index.html   ~3 KB   ← 极小 loader（明文、手工精简）
├─ assets/app.js   1.8 MB    ──►     ├─ g0.tpk      ~380 KB  ← 文本资产组（zopfli-gzip 单流压缩）
├─ assets/app.css  250 KB            ├─ g1.tpk      ~330 KB  ← 已压缩资产组（stored，不再二次压缩）
├─ img/*.png/jpg    400 KB           └─（可选）manifest.json
├─ fonts/*.woff2    300 KB
└─ data/*.json      100 KB
   合计 ~2.85 MB / 60 文件              合计 ~0.71 MB / 2~4 文件（约 4×）
```

### 3.2 档案格式 `.tpk`

自描述、流式友好的自定义容器（不需要标准 tar/zip，避免冗余字段）：

```
TPK 容器：
  magic "TPK1" + version + flags
  ┌─ 若 flags=DEFLATE：整个后续内容是一条 zopfli-gzip 流 ─┐
  │  文件表：{path, contentType, offset, length, sha256}[]  │  ← 路径在压缩流内，本身也被压缩
  │  文件数据区（连续拼接）                                 │
  └──────────────────────────────────────────────────────┘
  若 flags=STORED：同结构但不压缩（用于 jpeg/webp/avif/woff2 等已压缩资产）
```

- **文本组（g0）**：HTML/JS/CSS/JSON/SVG 等，先 minify 再合流，单条 deflate 流压缩（跨文件共享字典/哈夫曼表，比逐文件压缩多省 10~20%）。
- **存储组（g1）**：jpeg/webp/avif/woff2/mp4 等，不尝试压缩（gzip 对随机数据只有 ~0.03% 损耗，不值得），但保留去重与体积优化。
- 每组是一个链上文件；超 8.4 MB 自动分卷（`g0a`、`g0b`…）。

### 3.3 Loader（自解压引导页）

`index.html` 目标 ≤ 3 KB（明文上链，必须极限精简），职责：

1. `fetch('g0.tpk')` / `fetch('g1.tpk')`（并行；沙盒运行时已支持 fetch 改写）；
2. 原生 `DecompressionStream('gzip')` 解压文本组（Chrome 80+ / Safari 16.4+ / Firefox 113+ 全支持，**零解码器体积**）；
3. 解析文件表 → 为每个文件建 `blob:` URL；
4. 注入 import map（bare specifier → blob URL）、`<link>`/`<img>` 改写为 blob URL、以 `<script type="module" src=blob:...>` 执行入口 JS；
5. SPA/多页路由：`fallbackPath=/index.html` 时 shell 会把未知路由回落到 loader，loader 依据 `location.pathname` 从档案中取对应页面重新渲染（SW 网关真域名模式下 History 路由完整可用；预览沙盒本就只显示首页，无回退）；
6. 失败态双语提示（沿用生态惯例）。

**为什么选 gzip 系而不是 brotli**：`DecompressionStream` 原生只支持 gzip/deflate(-raw)，不支付任何解码器字节；zopfli（gzip 兼容，比 gzip -9 再小 5~8%）是默认。brotli-11 再省 15~20% 但需要把 ~30-60 KB 解码器放进明文 loader——作为 `--max` 极限档可选项（bundle > ~200 KB gzip 时回本）。

**单文件逃生门 `--single`**：整站嵌入一个 `index.html`（base64/base122 内嵌档案），零 fetch 依赖、fallback 天然可用，代价是 +14%（base122）~ +33%（base64）体积。默认双文件模式，Phase 0 若发现 fetch 改写不可靠则翻转默认。

### 3.4 压缩收益来自三个层级

1. **资产级（L1）**：esbuild（JS minify + tree-shake + 模块合并）、CSS 压缩、html-minifier、SVGO、oxipng/mozjpeg、可选 WebP/AVIF 转码、字体子集化（harfbuzzjs → woff2，只留用到的字形）、wasm-opt、JSON 压平。
2. **结构级（L2）**：
   - **文件合并**：60 文件 → 2~4 文件。每个链上文件都有固定开销（path + contentType 字符串进入 calldata、32B SHA-256、每文件一次 `putFile` 调用 ~50K+ gas），合并本身即省钱省事；
   - 内容寻址**去重**（重复图片/字体只存一份）；
   - 路径缩短（进档案后路径也被压缩，收益小但顺手）。
3. **全局级（L3）**：整组单流 zopfli-gzip；不可压缩资产隔离到 stored 组。

### 3.5 分桶与增量更新

`putFile` 是整文件替换，若全站一个档案，改一行代码也要全量重传。方案：

- 档案按**变更频率分桶**：`g0` 稳定桶（框架/依赖/字体/图片，含 hash 指纹自动识别 vendor）+ `g1` 易变桶（业务代码）+ 可选 `g2`（数据）；
- 更新时工具**读链上当前版本**（`read`/`readRange` 是公开 view 调用，走公共 CORS RPC）→ 解包 → 与新版本做内容寻址 diff → 只重传变更桶，其余桶原样保留；被淘汰的旧文件 `removeFile` 清理；
- 桶粒度可配置（`--buckets=auto|single|manual:spec.json`），auto 模式按目录约定（`/vendor`、`/assets`、`/data`）+ 跨版本稳定性聚类。

---

## 4. 交付形态：一个内核，三个前端

```
tapePack/
├─ packages/
│  ├─ core/        # @tapepack/core —— 纯 TS + WASM，浏览器/Node 双端可用，零 Node 专属依赖
│  │               #   pipeline / .tpk 编解码 / loader 生成 / 费用模型 / 链上 diff
│  ├─ loader/      # loader 模板与最小化产物（core 的构建期依赖）
│  ├─ cli/         # tapepack —— compress / deploy-plan / inspect / diff / estimate
│  ├─ mcp/         # @tapepack/mcp —— stdio + streamable HTTP 双传输
│  └─ web/         # 在线压缩站 —— 纯静态 SPA（本身就是个可上链的 DeWEB 站，自证闭环）
└─ docs/
```

### 4.1 在线网站（人类入口）

- 拖入 zip → 选预设（**极速 / 均衡 / 极限**，对应跳过慢速优化 / 默认 / brotli+激进图片档）→ 客户端 WASM 流水线（Web Worker 分阶段并行，进度可视）→ 报告 → 下载产物 zip 或**直连上链**；
- 全流程无后端：压缩在浏览器完成（隐私 + 零基础设施成本）；gas 价格从公共 BSC RPC（规范 §4.1 列出的 4 个均带 CORS）实时获取，BNB 价格可选 CoinGecko 公共 API；
- **直连上链**：ethers `BrowserProvider` + MetaMask 等钱包，直接构造 `putFile`/`appendChunk`/`setFallback`/`removeFile` 调用序列让持有者签名（`onlyEditor` 校验的是容器持有者 EOA 或 operator，普通钱包即可）；
- 报告内容：前后体积对比（按资产类别分组的旭日图）、每阶段节省、预计 gas/BNB/USD、与"直接上链"的对照、"是否 100% on-chain"检查（镜像内核 §8 徽标逻辑：检出 http(s) 离链引用即警示）。

### 4.2 MCP Server（AI 入口，对接 TapeCode 等）

包名 `@tapepack/mcp`，stdio（本地）+ streamable HTTP（远程）双传输。Tools：

| Tool | 输入 | 输出 |
|---|---|---|
| `tapepack_compress` | 站点目录/zip 路径（本地）或 zip 数据；options（preset 等） | 产物路径、前后体积、报告 JSON |
| `tapepack_estimate` | 站点输入或体积摘要 | 三档预估（原始/minify/全压缩）gas+USD |
| `tapepack_inspect` | 链上站点名或容器地址 | 文件清单、体积、是否 TapePack 格式、可优化空间 |
| `tapepack_deploy_plan` | 产物目录 + 目标容器 | 精确调用序列 JSON（合约、calldata、gas 预估）——交由持有密钥的一方执行 |
| `tapepack_diff` | 产物 vs 链上现状 | 最小增量重传方案 |

典型编排（TapeCode 场景）：AI 生成应用 → `tapepack_compress` → `tapepack_deploy_plan` → 用户确认后执行上链。MCP 默认不持有密钥；CI 场景可通过环境变量注入签名端点。

### 4.3 CLI（脚本/CI 入口）

```bash
tapepack compress ./dist -o ./tp-dist --preset balanced
tapepack estimate ./dist
tapepack inspect tape://<name>.tape/
tapepack deploy ./tp-dist --container 0x... --via keyfile|wallet
tapepack diff ./tp-dist --site <name>          # 增量方案
```

---

## 5. 链上集成细节

1. **产物文件集**：`index.html`（loader）、`g0.tpk`、`g1.tpk`…（各 ≤ 8.4MB，超限自动分卷）、可选 `manifest.json`（调试用，明文，可关）。
2. **上传序列**：对每个产物文件 `putFile`（首 24KB）+ `appendChunk`×N；更新时先对新版本文件操作，再 `removeFile` 删除被淘汰路径；SPA 设 `setFallback('/index.html')`。
3. **并发与断点**：每文件是独立事务序列，天然可断点续传；工具输出 deploy plan 支持部分执行后重入。
4. **部署后验证**：`read`/`readRange` 回读 → SHA-256 复核（与内核同构）→ 可选用 TapeKit 查看器做渲染冒烟。
5. **成本护栏**：上传前按 §1.3 公式给出硬预估并要求确认（web UI / MCP 均返回）。

---

## 6. 典型收益测算（示例）

假设典型 TapeCode 生成应用：JS 1.8MB + CSS 250KB + 图片 400KB + 字体 300KB + JSON/HTML ~100KB ≈ **2.85MB / 60 文件**。

| 方案 | 链上体积 | gas（≈220/B） | 0.1 gwei + BNB=$600 | 1 gwei + BNB=$600 |
|---|---|---|---|---|
| 直接上链（已 minify） | 2.85 MB | 627M | ≈ $37.6 | ≈ $376 |
| 仅 L1 资产级优化 | ~1.9 MB | 418M | ≈ $25 | ≈ $251 |
| **TapePack 均衡档**（文本组 zopfli ~380KB + 图片优化 240KB + 字体子集 90KB + loader 3KB） | **~0.71 MB** | **157M** | **≈ $9.4（-75%）** | **≈ $94（-75%）** |

同等预算下可上链的应用复杂度 ×4。文本类资产单独看可达 5~7×（zopfli 跨文件单流 + minify + 合并的叠加效应）。

---

## 7. 技术选型

| 模块 | 选型 | 说明 |
|---|---|---|
| 内核语言 | TypeScript | 浏览器/Node 双端 |
| JS/CSS 压缩 | esbuild（WASM 版浏览器可用），可选 swc/terser 激进档 | 顺带完成模块打包合并 |
| HTML | html-minifier-terser | |
| 全局压缩 | zopfli（WASM）默认；brotli-11（WASM）`--max` 档 | 解压端零成本（原生 API） |
| 图片 | oxipng / mozjpeg / squoosh 系 WASM；可选 WebP/AVIF 转码 | 有损转码需显式 opt-in 与质量参数 |
| SVG | SVGO（纯 JS） | |
| 字体 | harfbuzzjs 子集化 + woff2 编码（WASM） | 中文字体收益巨大（全量 CJK 字形常 >5MB） |
| wasm | binaryen wasm-opt（可选） | |
| 链交互 | ethers v6 + 公共 CORS BSC RPC | 读免费；写走钱包签名 |
| MCP SDK | @modelcontextprotocol/sdk | |
| Web UI | Vite + 纯静态 | 产物本身可上链自证 |

---

## 8. 风险与对策

| 风险 | 影响 | 对策 |
|---|---|---|
| 沙盒预览模式 CSP 对 blob: script / import map 的实际支持度 | loader 在预览模式下不执行 | **Phase 0 真机验证清单第一条**；逃生门：data: URL 脚本 / `--single` 单文件模式 / `--no-bundle`（仅 L1+L2，仍有 ~40-60% 收益） |
| `fetch('g0.tpk')` 在各 shell 的改写可靠性 | 取不到档案 | 同上，`--single` 内嵌模式兜底 |
| SPA fallback 语义在不同 shell 的差异 | 多页/路由站点降级 | 文档明确"预览仅首页"；真域名网关模式验证 History 路由 |
| 8.4MB 单文件 / 32MB 整站上限 | 超大站点 | 自动分卷；报告提示有效复杂度上限（压缩后 32MB ≈ 原始 100MB+） |
| `putFile` 整文件替换放大更新成本 | 迭代频繁的站点 | §3.5 分桶 + 链上 diff 增量重传 |
| 解压炸弹 / 恶意 zip（工具自身安全） | 在线站 / MCP 被打爆 | 展开后总量硬上限（如 64MB）、压缩比异常拒绝、zip-slip 路径穿越防护、MCP 输入路径白名单 |
| DecompressionStream 兼容性 | 极老浏览器 | 2023 起全主流支持，作为明确 baseline 写入文档 |
| WASM 客户端性能（超大站点） | 在线压缩超时 | 分 Worker 流水线 + 进度；CLI/服务端模式兜底 |
| 生态演进（未来 TAP 原生压缩） | TapePack loader 模式被原生方案取代 | 这是好事：TapePack 增加 `--native` 输出模式即可平滑切换，压缩内核与报告体系全部复用 |

---

## 9. 里程碑

**Phase 0 — 验证 Spike（约 1 周，先于一切编码）**
1. 手工构建最小 loader + .tpk 站点（<10KB），上链（主网微额费用，或 anvil 主网 fork + 自部署 SiteRegistry 副本用于 CI）；
2. 在真实 TapeKit 查看器 / 扩展 / SW 网关三种 shell 下验证清单：blob: 脚本、import map、fetch 改写、DecompressionStream、多页 fallback、真域名 History 路由；
3. 用真实交易回执校准每字节 gas 成本模型；
4. 产出 go/no-go 结论与默认模式选择（双文件 vs 单文件）。

**Phase 1 — @tapepack/core + CLI（v0.1）**
- 完整流水线（L1/L2/L3）、.tpk 编解码、loader 生成、报告、estimate；
- 金样本测试（fixture 站点 + roundtrip 字节一致性 property test + TapeKit `test/render-fixture.html` 作为本地渲染回归）。

**Phase 2 — 在线网站（v0.2）**
- 纯静态 SPA、三档预设、进度与报告可视化、费用实时估算、钱包直签上链。

**Phase 3 — MCP Server（v0.3）**
- 五个 tools、双传输、TapeCode 编排示例（文档 + 示例 MCP 配置）。

**Phase 4 — 生态推进（持续）**
- 增量 diff 部署打磨；
- 向 TAPs 仓库提 **"On-Chain Website File Compression"** 提案（先开 Idea issue，按 TAP-01 流程）：`putFile` 增加 `contentEncoding` 字段或 contentType 参数约定，内核校验 SHA-256 后、服务前解压——通过后全生态原生受益，TapePack 切换 `--native` 模式零成本迁移；
- 与 HashPort / TapeCode 探讨集成进各自部署流水线。

---

## 10. 开放决策点（待确认）

1. **默认产物模式**：双文件（更省）vs 单文件内嵌（更稳）——待 Phase 0 实测后定；
2. **有损图片转码**默认关闭、质量参数默认值——需与 TapeCode 生成应用的图片使用习惯对齐；
3. **MCP 是否内置 `deploy` 执行**（带密钥）还是只出 plan——v1 倾向只出 plan；
4. 在线站是否以 DeWEB 形式自身上链（自证闭环叙事好，但 WASM 依赖体积大，可能违反 100% on-chain 徽标）——v1 先普通静态托管；
5. 项目开源协议（建议 MIT）与命名（TapePack / tpk 格式名）确认。

---

## 附：关键事实来源

- TapeKit 内核与规范：`github.com/TapeOutProtocol/TapeKit`（SPEC.md v0.2、GUIDE.md，MIT）
- TAPs 提案库：`github.com/TapeOutProtocol/TAPs`（TAP-01 流程；暂无压缩相关提案）
- TapeOut 生态与 DeWEB 模型：TapeWorld 生态目录（tapeworld.shop/ecosystem）、社区周报与解析文章（X @BruceBlue 等）
- TapeCode.ai：AI 代码编辑器，"10 分钟发布商业应用"，一键发布
