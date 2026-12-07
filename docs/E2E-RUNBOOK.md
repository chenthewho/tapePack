# 上链操作手册

> 把 TapePack 产物部署到 DeWEB 容器（BNB / X Layer / Base），以及之后的增量更新与验证。
> TapePack 不接触主钱包私钥。2026-10-17 已在 X Layer `tape://1.2.344.tape/` 真实上链验证（多页站点首页与 `page2.html` 可直接打开）。

## 前提

- 一个**已开通**的电路容器（容器付过开通费；网页版会显示「未开通」并禁止上传）；
- 持有该电路 NFT 的钱包（持有人才能授权写入）。

## 方式一：网页版「连接钱包上传」（推荐）

压缩完成后点「连接钱包上传 →」：连接钱包（浏览器扩展，或 WalletConnect 扫码连手机钱包）→ 选链与容器（自动列出你持有的容器及公开状态）→ 交易计划 → 上传 → 完成。已在链上的非 TapePack 站点：在「测试你的站点」输入站点名 / 容器地址，读回压缩后同样「连接钱包重新上传」。

- 操作员模式（与 TapeCode 一致）：主钱包只确认「给临时钱包充值」「授权临时钱包写入 2 小时」两笔，其余由临时钱包写入，结束自动退回余额；授权 2 小时后自动失效。
- **增量**：容器里已有 TapePack 档案时自动只上传变化的文件（增量卷 + 入口）。
- 详见 [UPLOAD.md](UPLOAD.md)。手机钱包经 WalletConnect 连接需在 https 正式域名下验证（见该文「待验证」）。

## 方式二：交给 TapeCode 上传

网页版已不提供下载 zip。用命令行 `node packages/core/src/cli.mjs pack <站点目录> <产物目录>` 压缩，把产物目录里除 `tpack-report.json`、`tpack-manifest.json` 以外的文件打成 `<站点名>-tapepack.zip`，打开 tapecode.ai，在首页「导入 zip 或文件…」导入后上传。导入约定以其官方文档为准。

## 方式三：命令行 + 钱包签名页（每笔由主钱包签）

```bash
node packages/core/src/cli.mjs pack <站点目录> <产物目录>                       # 首次：整体打包
node packages/core/src/cli.mjs pack <站点目录> <产物目录> --base <站点名>         # 更新：以链上现有档案为基准增量打包
node packages/core/src/cli.mjs deploy-page <产物目录> --container 0x<容器> --chain xlayer --site <站点名>
node packages/core/src/cli.mjs serve-deploy <产物目录>                          # → http://localhost:8130/
```

在**装有钱包扩展的浏览器**里打开 http://localhost:8130/（扩展默认不注入 `file://`；Claude 应用内置浏览器没有扩展）：连接钱包并切链 → 全部部署（逐笔签名，进度存在页面里，断了重开会跳过已完成的笔）→ 读链复核。

交易一律发往该链 **SiteRegistry**（不是容器地址；容器是 calldata 第一个参数）。CI / 无钱包环境可用 `deploy <产物目录> --container 0x… --key env:TAPEPACK_PRIVATE_KEY`（私钥只从环境变量读）。

## 部署后验证

```bash
node packages/core/src/cli.mjs inspect <站点名>                       # 链上清单：文件、大小、SHA-256
node packages/core/src/cli.mjs diff <产物目录> --site <站点名>          # 全部 same 即与本地产物一致
```

| 外壳 | 方式 | 验证点 |
|---|---|---|
| 浏览器 / 扩展 | 地址栏 `tape://<站点名>.tape/`、`tape://<站点名>.tape/<页面>.html` | 首页与各页面可直接打开 |
| 查看器 | TapeKit 查看器输入站点名 | 沙盒渲染（预览模式；站内链接由查看器整页导航） |
| SW 网关 | 网关域名访问 | 真域名模式：fetch、前端路由、深链 |

## 常见问题

- **交易回滚 `NotOwner()`**：钱包不是该容器持有人（或不是当前操作员）；网页版连接时会检查。
- **`tape://…/xxx.html` 404**：有扩展名的路径不走 fallback（SPEC §6）。多页站点每个 HTML 页都有链上入口文件，确认对应入口已上传。
- **删掉页面后旧入口仍能打开**：显示的是首页内容（页面已从档案删除）；在交易计划里勾选「同时删除链上多余的 N 个文件」清掉旧入口。
- **想发 BNB / Base**：网页版顶部切链；命令行 `--chain bnb` / `--chain base`。
