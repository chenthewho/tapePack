# TapePack × TapeCode 对接

> 2026-10-17。TapeCode 行为取自 tapecode.ai 线上前端（`assets/main-BCipVmD3.js`）的只读分析，以实际代码为准。

## 现状：TapeCode 能接收什么

| 入口 | 行为 | 能否用于「带文件跳转」 |
|---|---|---|
| 首页「导入 zip 或文件…」/「导入文件夹…」 | 桌面走 `showDirectoryPicker`，移动端走文件选择；单个 `.zip` 直接解开导入 | 能，但需用户手动选文件 |
| `?open=<url>` | 启动时在 TapeCode **内置浏览器标签**里打开该网址 | 不能：只是浏览，不导入 |
| `/u/<电路ID>` | 打开某个电路的个人主页 | 不能 |
| `message` 事件 | 只接受**同源**消息（`tape-eth-req` / `tape-state`，给内嵌预览用） | 不能：跨站消息被忽略 |

结论：**目前没有跨站把文件交给 TapeCode 的入口**，「一键带文件跳转」需要 TapeCode 增加一个接收端（见下文协议）。因此 TapePack 网页版**内置了与 TapeCode 一致的上链流程「连接钱包上传」**（[UPLOAD.md](UPLOAD.md)），不必跳转；结果卡上仍保留「交给 TapeCode」按钮（下载 zip + 打开 tapecode.ai）给习惯在 TapeCode 管理项目的用户。

## zip 目录约定（TapePack 产物 → TapeCode 导入）

TapeCode 解 zip 的规则：

1. 跳过目录条目和 `__MACOSX/`；
2. 所有条目都在同一个顶层目录下时，去掉这层目录；
3. 丢弃任何一段以 `.` 开头或等于 `node_modules` 的路径；
4. 项目名 = zip 文件名去掉 `.zip`。

TapePack 产物 zip 据此约定：

```
<站点名>-tapepack.zip          ← 文件名即 TapeCode 项目名
├── index.html                ← 根目录 = 全部上链文件，原样上传
├── page2.html                   （多页站点：每个 HTML 页一个入口）
├── tpk-loader.js                （多页站点：共享引导脚本）
├── tpk-base.js                  （多页站点：内嵌的首屏档案，小站才有）
├── g0.tpk / g0b.tpk …           （首屏文本档案卷；小站内嵌进入口，没有这个文件）
├── g1.tpk / g1b.tpk …           （首屏存储档案卷）
├── g2.tpk / g3.tpk …            （延后档案卷：懒加载路由 / 图片媒体，首屏不等它们）
└── .tapepack/report.json     ← 报告：以 . 开头，TapeCode 不导入、不上链
```

- 根目录**不放任何非上链文件**（以前的 `tpack-report.json` 会被当成站点文件上链，已移入 `.tapepack/`）。
- 文件名、相对路径即链上路径，不能改名或再套一层目录以外的结构。
- fallback 设为 `index.html`（无前导斜杠）。

## 建议的一键协议（需 TapeCode 实现接收端）

零上传、纯浏览器、两边各几十行：

```
TapePack                                   TapeCode（新标签）
  w = window.open('https://tapecode.ai/?import=tapepack')
                                     ←──  opener.postMessage({ type: 'tapecode-import-ready' }, '*')
  校验 event.source === w
  w.postMessage({ type: 'tapecode-import', name, files: [{ path, bytes }] },
                'https://tapecode.ai', [各 bytes.buffer])   ──→
                                          校验 event.origin 在白名单（如 https://tapepack.xxx）
                                          与 ?import=tapepack 匹配；按上面 zip 约定落地为项目；
                                          弹确认「来自 TapePack 的项目 <name>，N 个文件」
                                     ←──  opener.postMessage({ type: 'tapecode-import-done', project }, origin)
```

要点：

- 文件经 `postMessage` 的 transferable 直接传 ArrayBuffer，不经过任何服务器（与 TapePack「零上传」一致）。
- TapeCode 端必须校验 `event.origin` 白名单，并让用户确认后再落地，防止任意网站往用户浏览器里塞项目。
- 不用 `?import=<文件网址>`：那需要把产物先传到某个服务器并开 CORS，违背零上传。
- TapeCode 也可直接内置 TapePack（MCP / `@tapepack/core` 的 `assemble.mjs` 无 Node 依赖），在「上传到链上」前自动压缩，这是体验最好的形态。
