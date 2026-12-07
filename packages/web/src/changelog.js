// 版本日志（网站「更新日志」弹窗）。新版本加在最前面；第一项即当前版本号（压缩报告里的 version 也取它）。
// 只写用户能感知的变化，技术细节留在 git 提交说明里。

export const CHANGELOG = [
  {
    v: '1.5.0', date: '2026-10-23',
    zh: {
      title: '交给 AI 上链',
      items: [
        '新增「交给 AI」：复制一段提示词，发给 Codex、Claude Code、Cursor 等 AI 编程工具，它会帮你打包、报价、上链，你只需要在钱包里确认两笔',
        '币价直接读取链上 Chainlink 预言机，费用的美元换算更稳定，不依赖第三方行情网站',
        '上传结束后临时钱包余额退回更可靠：遇到网络波动会自动重试',
        '上传完成后的读链复核更准确：节点同步较慢时会稍等再核对',
      ],
    },
    en: {
      title: 'Hand it to AI',
      items: [
        'New “Hand it to AI”: copy one prompt and send it to Codex, Claude Code, Cursor or another AI coding tool — it packs, quotes and deploys for you, and you just confirm twice in your wallet',
        'Token prices now come straight from on-chain Chainlink oracles, so USD figures are steadier and no third-party price site is needed',
        'More reliable refunds of the temporary wallet’s balance after an upload — it retries automatically through network hiccups',
        'More accurate read-back check after uploading — it waits a moment when nodes are slow to sync',
      ],
    },
  },
  {
    v: '1.4.0', date: '2026-10-21',
    zh: {
      title: '压缩更稳',
      items: [
        '支持 WebP 图片压缩：无损 WebP 自动重新编码，画质不变（立绘、插画类图片实测省 20% 以上）',
        '有多个脚本入口的网站压缩效果更好：共用的代码不再重复打包',
        '兼容更多网站：使用安全策略（CSP）、脚本完整性校验、延迟加载脚本、Tailwind 等的网站，压缩后的显示和运行与原站一致',
        '清理链上多余文件时自动保留 .well-known 等供其他程序读取的文件',
      ],
    },
    en: {
      title: 'More reliable compression',
      items: [
        'WebP support: lossless WebP images are re-encoded automatically with no quality change (20%+ smaller on illustration-heavy sites)',
        'Better compression for sites with several script entry points — shared code is no longer bundled twice',
        'Works with more sites: sites that use a Content Security Policy, script integrity checks, deferred scripts or Tailwind now look and run just like the original after compression',
        'Cleaning up leftover on-chain files now automatically keeps .well-known and other files that other programs read',
      ],
    },
  },
  {
    v: '1.3.0', date: '2026-10-18',
    zh: {
      title: '图片优化',
      items: [
        '网页版支持图片压缩：PNG 自动无损压缩，画质不变，截图、图标实测省 5%～29%',
        '新增「JPEG 图片有损压缩」选项（默认关闭）：照片类图片可再省 70% 以上；带拍摄方向或广色域色彩的照片会自动跳过，避免转向、偏色',
        '新增有损效果对比：用你站点里的图片现场演示，左右拖动对比原图与压缩后，可放大到 100% 看细节',
        '压缩前分析会写明图片怎么处理（几张 PNG 会自动压缩）',
        '新增更新日志',
        '上链后的网站打开更稳：网关读链偶尔失败时自动重试，不再出现页面某部分加载不出来',
      ],
    },
    en: {
      title: 'Image optimization',
      items: [
        'Images are now optimized in the browser: PNGs are recompressed losslessly and automatically (no quality change), saving 5–29% on real screenshots and icons',
        'New “Lossy JPEG compression” option (off by default): photos shrink by 70%+; photos with an orientation tag or wide-gamut color are skipped so they never rotate or shift color',
        'New side-by-side preview using an image from your own site — drag to compare, zoom to 100% for detail',
        'The pre-compression analysis now says how images will be handled',
        'New changelog',
        'More reliable loading on-chain: when the gateway briefly fails to read the chain, the page retries instead of leaving parts unloaded',
      ],
    },
  },
  {
    v: '1.2.0', date: '2026-10-17',
    zh: {
      title: '一键上链',
      items: [
        '连接钱包直接上传到链上：主钱包只需确认 2 笔，其余由临时钱包自动写入',
        '并行写入（最多 8 笔同时进行），大项目上传更快',
        '中断后可续传，已写入的部分不用重新付钱；临时钱包余额会自动退回',
        '收费上线：只收省下金额的 20%，单次封顶 $2，省不到 $0.10 免费；按实时币价计算',
        '交易计划写明收费明细，可选「整体重新打包」',
        '打开更快：图片和懒加载页面延后读取；居中加载动画显示进度；TapePack 自身首屏从 5.65 MB 降到 1.89 MB',
        '按安全审计加固：临时钱包钥匙加密保存，写入授权 2 小时后自动失效',
      ],
    },
    en: {
      title: 'One-click on-chain upload',
      items: [
        'Connect a wallet and upload straight to the chain — your wallet confirms just 2 transactions, a temporary wallet writes the rest',
        'Parallel writes (up to 8 in flight) for faster uploads of large projects',
        'Interrupted uploads resume without paying again for what is already written; leftover balance is refunded automatically',
        'Pricing: 20% of what you save, capped at $2 per upload, free when you save under $0.10 — at live prices',
        'The upload plan itemizes the fee; optional “Repack everything”',
        'Faster loading: images and lazy pages load later; a centered loader shows progress; TapePack’s own first screen dropped from 5.65 MB to 1.89 MB',
        'Hardened per a security audit: temporary keys are stored encrypted, write permission expires after 2 hours',
      ],
    },
  },
  {
    v: '1.1.0', date: '2026-10-17',
    zh: {
      title: '网页版上线',
      items: [
        '在浏览器里压缩网站，文件不离开本机',
        '自动剔除没用到的文件（README、source map、设计稿等）',
        '大文件自动分片，突破单文件 8 MB 上限；整站最大 64 MB',
        '支持单页、多页网站，以及 Vue / React 构建产物（含懒加载路由、Web Worker）',
        '增量更新：网站更新时只上传变化的部分',
        '「测试你的站点」：输入链上站点名，看看能省多少',
      ],
    },
    en: {
      title: 'Web app launch',
      items: [
        'Compress your site in the browser — files never leave your machine',
        'Unused files (READMEs, source maps, design drafts…) are dropped automatically',
        'Large files are split automatically, beyond the 8 MB per-file limit; sites up to 64 MB',
        'Single-page and multi-page sites, plus Vue / React builds (lazy routes, Web Workers)',
        'Incremental updates: only changed files are uploaded',
        '“Test your site”: enter an on-chain site name to see what you’d save',
      ],
    },
  },
  {
    v: '1.0.0', date: '2026-10-16',
    zh: {
      title: '首个版本',
      items: [
        '自解压压缩方案：压缩后的网站在未修改的 TapeKit 里直接打开',
        '命令行工具与 MCP（可接入 TapeCode 等 AI 构建器）',
        '支持 BNB Chain / X Layer / Base 三链费用对比',
      ],
    },
    en: {
      title: 'First release',
      items: [
        'Self-extracting archives that open as-is in unmodified TapeKit',
        'Command-line tool and MCP server (for AI builders such as TapeCode)',
        'Cost comparison across BNB Chain, X Layer and Base',
      ],
    },
  },
];

export const APP_VERSION = CHANGELOG[0].v;
