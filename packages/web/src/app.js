// TapePack 官网 + 工作台（设计稿 design/Main.html 的组件逻辑，接入真实功能）
import './fonts.js';
import { DCLogic, mount } from './dc.js';
import { wbInitial, wbController, wbVals, guardWindowDrop } from './workbench.js';
import { adInitial, adController, adVals } from './addr.js';
import { dpInitial, dpController, dpVals } from './deploy.js';
import { refreshPrices, onPrices } from './prices.js';
import { CHANGELOG, APP_VERSION } from './changelog.js';
import { wcBlocked } from './wallet.js';

const WC_BLOCKED = wcBlocked(); // tape:// 预览沙箱等存储不可用的环境：不提供扫码连接（见 wallet.js wcBlocked）

// tape:// 把页面放在没有 allow-forms 的沙箱 iframe 里，<form> 提交会被浏览器拦下：输入框改用回车键触发
const onEnter = (f) => (e) => { if (e.key === 'Enter' && !e.isComposing) f(e); };

export class Component extends DCLogic {
  constructor(props) {
    super(props);
    let lang = 'zh';
    try { const v = window.localStorage.getItem('tp-lang'); if (v === 'en' || v === 'zh') lang = v; } catch (err) {}
    this.state = { lang, tab: 'upload', addr: '', faq: 0, active: 'top', prog: 0, cnt: 0, res: 1, wallet: null, walletIdx: -1, walletOpen: false, walletMenu: false, wal: null, walletList: [], walletErr: '', logOpen: false, logNew: false, mcpCopied: '', mcpOpen: false, wb: wbInitial(), ad: adInitial(), dp: dpInitial() };
    this._D = this._dicts();
    this._wb = wbController(this);
    this._ad = adController(this);
    this._dp = dpController(this);
    this._onAddrResult = () => {
      this.setState({ res: 0 });
      this._tween('res', 1200);
      setTimeout(() => document.getElementById('save')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
    };
    // 更新日志弹窗：同上的焦点进出；看过最新版本后去掉版本号旁的小圆点（只记在本机，读写失败就当没看过）
    try { this.state.logNew = window.localStorage.getItem('tp-log-seen') !== APP_VERSION; } catch (err) { this.state.logNew = true; }
    this._openLog = () => {
      this._lFocus = document.activeElement;
      try { window.localStorage.setItem('tp-log-seen', APP_VERSION); } catch (err) {}
      this.setState({ logOpen: true, logNew: false, walletMenu: false });
    };
    this._closeLog = () => {
      this.setState({ logOpen: false });
      const f = this._lFocus; this._lFocus = null;
      if (f && f.focus) setTimeout(() => { try { f.focus(); } catch (err) {} }, 0);
    };
    this._logRef = (el) => { if (el) el.querySelector('[data-lclose]')?.focus(); };
    this._onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (this.state.logOpen) this._closeLog();
      else if (this.state.wb.prevOpen) this._wb.closePrev();
    };
    if (import.meta.env.DEV) window.__tpWb = this._wb; // 开发调试：自动化里直接喂文件集
    this._t0 = performance.now();
    this._titleDefs = [{ i: 1, id: 'how', label: 'HOW' }, { i: 2, id: 'try', label: 'TRY' }, { i: 3, id: 'works', label: 'WORKS' }, { i: 4, id: 'faq', label: 'FAQ' }];
    this._ticks = Array.from({ length: 101 }, (_, k) => ({ top: k + '%', major: k % 5 === 0, w: k % 5 === 0 ? '20px' : '10px', o: k % 5 === 0 ? 0.8 : 0.4, n: k }));
    // —— 刻度尺：悬停显示视窗框，点击 / 拖动跳转 ——
    const rulerParts = () => {
      const rl = document.querySelector('[data-ruler-root]');
      return rl ? { rl, win: rl.querySelector('[data-r="win"]'), bar: rl.querySelector('[data-r="hover"]') } : null;
    };
    const jump = (y, H, behavior) => {
      const docH = document.documentElement.scrollHeight, vh = window.innerHeight;
      window.scrollTo({ top: Math.max(0, Math.min(docH - vh, (y / H) * docH - vh / 2)), behavior });
    };
    this._rulerMove = (e) => {
      const p = rulerParts();
      if (!p) return;
      const r = p.rl.getBoundingClientRect();
      const y = Math.max(0, Math.min(r.height, e.clientY - r.top));
      const wh = Math.max(16, (r.height * window.innerHeight) / document.documentElement.scrollHeight);
      p.win.style.height = wh + 'px';
      p.win.style.transform = 'translate3d(0,' + Math.max(0, Math.min(r.height - wh, y - wh / 2)).toFixed(1) + 'px,0)';
      p.win.style.opacity = '1';
      p.bar.style.transform = 'translate3d(0,' + y.toFixed(1) + 'px,0)';
      p.bar.style.opacity = '1';
      if (this._drag && !(e.buttons & 1)) this._drag = false;
      if (this._drag) jump(y, r.height, 'instant');
    };
    this._rulerLeave = () => {
      if (this._drag) return;
      const p = rulerParts();
      if (p) { p.win.style.opacity = '0'; p.bar.style.opacity = '0'; }
    };
    this._rulerDown = (e) => {
      const p = rulerParts();
      if (!p) return;
      this._drag = true;
      try { p.rl.setPointerCapture(e.pointerId); } catch (err) {}
      const r = p.rl.getBoundingClientRect();
      jump(e.clientY - r.top, r.height, 'smooth');
      e.preventDefault();
    };
    this._rulerUp = (e) => {
      this._drag = false;
      const p = rulerParts();
      try { if (p) p.rl.releasePointerCapture(e.pointerId); } catch (err) {}
    };
  }
  // —— 中英文案 ——
  _dicts() {
    const zh = {
      homeAria: 'TapePack 首页', xAria: '在 X 上联系 @thewhoChen（新窗口打开）', navAria: '主导航', idxAria: '章节索引', langLabel: '语言', footAria: '页脚',
      nav: ['怎么用', '试一试', '原理', '常见问题'],
      connect: '连接钱包', walletMenuAria: '钱包已连接，打开菜单', disconnect: '断开连接', start: '▶ 开始压缩', seeSave: '看看能省多少', logTitle: '更新日志', logBtn: '更新日志', logLatest: '最新', verAria: (v) => '当前版本 v' + v + '，查看更新日志',
      h1a: '体积更小，文件更少，', h1b: '费用更低。',
      subA: '上传到链上的费用由', subB: '数据大小', subC: '和', subD: '文件数量', subE: '决定，TapePack 把两者一起降下来。',
      bigA: '以更低的存储成本，支持', bigB: '大型 DeWEB 应用', bigC: '完整上传至链上。',
      cassetteAria: '卡带示意：单页应用，原始 96.0 KB，压缩后 18.9 KB', tapeLabel: 'spa.tpk — 单页应用示例',
      ledLabel: 'DeWEB 应用上传到链上，平均节省费用', ledAria: '50% 到 80%', ledEx: '示例 · 单页应用：96.0 KB → 18.9 KB，6 个文件 → 2 个，费用 −80.2%',
      secHow: '怎么用', howH2: '三步，上传到链上。',
      steps: [['拖入站点', '文件夹或 zip，留在你的电脑里。'], ['一键压缩', '无损压缩，几秒出结果。'], ['连接钱包上传', '连上钱包确认即可。']],
      orig: '原始', packed: '压缩后', txDone: '2 笔交易 · 已上传',
      trust: ['浏览器本地处理', '无损压缩', '网站无需改动'],
      secTry: '现在试试', local: '文件不离开本机', tryH2: '试试你的站点。', entryAria: '入口',
      // —— 交给 AI（MCP）——
      mcpEyebrow: '或者 · 交给 AI', heroMcp: '交给 AI 上链',
      mcpH3: '让 AI 帮你压缩上链。',
      mcpLead: '不想自己操作？复制一段提示词，发给你的 AI 编程工具（Codex、Claude Code、Cursor 等）：它会帮你打包、报价、上链，你只需要在钱包里点两次确认。',
      mcpS1t: '复制提示词', mcpS1d: '点右边的按钮，复制一段写好的话。',
      mcpS2t: '粘贴给 AI', mcpS2d: '在你的网站项目里打开 AI 编程工具，粘贴发送。没装 TapePack 的话，它会自己装好；不支持的话，它会帮你整理好文件，提示你在本页上传。',
      mcpS3t: '选方案，钱包确认', mcpS3d: 'AI 会告诉你要花多少钱、让你选方案；确认后浏览器弹出授权页，用持有站点的钱包确认两笔，就上链了。',
      mcpPromptHead: '提示词', mcpCopyPrompt: '复制提示词', mcpCopied: '已复制 ✓', mcpCopyFail: '复制失败：点下面「看看提示词写了什么」展开，选中后手动复制',
      mcpPromptSub: '复制后粘贴给 AI 就行，不用改。', mcpShowPrompt: '看看提示词写了什么',
      mcpPrompt: '请用 TapePack 把这个项目的网站压缩后部署到 DeWEB 链上。我不太懂技术，请一步步帮我，需要我做决定时再问我。\n\n'
        + '1. 先检查你是否有 tapepack 的 MCP 工具（tapepack_deploy 等）。没有的话帮我安装：Claude Code 运行 claude mcp add tapepack -s user -- npx -y @tapepack/mcp；其他 AI 工具在 MCP 配置里加入 {"command": "npx", "args": ["-y", "@tapepack/mcp"]}。装好后告诉我怎么重开会话。\n'
        + '2. 部署到哪个链上站点由我决定，不要猜：先问我站点名（如 1.2.344）。我不记得的话，问我持有站点的钱包地址，用 tapepack_sites 列出来让我选。\n'
        + '3. 找到要上链的构建产物目录（含 index.html，如 dist/）；项目需要构建就先构建。\n'
        + '4. 用 tapepack_deploy 先报价（不带 confirm）。如果给出「增量上传」和「整体重传」两种方案，用简单的话把每种要花多少钱、有什么区别、推荐哪个告诉我，让我选。\n'
        + '5. 我确认后再部署（confirm=true，带上我选的方案）。浏览器会打开授权页，我用持有站点的钱包确认两笔：给临时钱包充值（含服务费）、授权它写入 2 小时。\n'
        + '6. 用 tapepack_deploy_status 跟进，把进度和最终结果（链上地址、花费、服务费、读链复核）告诉我。\n\n'
        + '如果你不支持 MCP（或装不上），不要让我去终端操作：先把网站整理好（构建产物目录，根目录有 index.html），告诉我这个文件夹在哪；然后提示我打开 https://1-2-344.tapekit.org/#try ，把这个文件夹拖进去（或点「选择文件夹」），压缩完成后点「连接钱包上传」，按页面提示用持有站点的钱包确认。\n\n'
        + '我的站点名：（可选，如 1.2.344；不填就问我）\n\n'
        + '不要向我索要私钥或助记词。',
      tabUpload: '选择站点文件', tabAddr: '测试你的站点',
      dropTitle: '把站点文件夹或 zip 拖到这里', dropSub: '在浏览器里压缩，马上告诉你能省多少。', chooseFiles: '选择文件',
      addrTitle: '已经在链上了？看看使用 TapePack 能省多少。', addrLabel: '站点名或容器地址', addrPh: 'xxx.tape 或 0x…', addrSubmit: '看看能省多少 →', loading: '正在读取链上文件…',
      resHead: '能省多少', resChain: 'BNB Chain · 自动识别', resH3: '用 TapePack 重新上传，可以省下', fee: '费用', approx: '约合',
      current: '现在链上的版本', curSize: '96.0 KB · 6 个文件', withTp: '用 TapePack', newSize: '18.9 KB · 2 个文件',
      deployOn: '连接钱包重新上传 →', deployOff: '连接钱包重新上传 →', deployNote: '预估值，以实际交易为准',
      secWorks: '工作原理', worksH2: '先压缩，再上传到链上。',
      w1t: '你的站点', w1d: 'HTML、JS、CSS、图片，原样拖进来。',
      w2v: '剪枝 · 合并 · gzip', w2t: '浏览器内压缩', w2d: '去掉没用到的文件，其余打包压缩，无损。',
      archive: '.tpk 档案', w3t: '只把压缩包传到链上', w3d: '一个约 3 KB 的引导页，加压缩档案。',
      w4t: '打开时自动解压', w4d: '浏览器原生解压，页面和原来一模一样。',
      fA: '上传费用 ≈ ', fB: '数据大小', fC: ' × 每字节单价 + ', fD: '文件数', fE: ' × 每个文件的固定开销',
      fNote: '每字节约 216 gas · 每个文件（每 24 KB 一段）另加约 7.7 万 gas · gas 是链上的计费单位，按当时的 gas 价格和币价折算成钱 · L2 另计 L1 数据费',
      secFaq: '常见问题',
      faqs: [
        ['压缩会影响网站功能吗？', '不会。压缩是无损的，产物在 TapeKit 下直接运行。'],
        ['压缩之前需要做什么准备？', '请先在 TapeCode 中完成「安全升级」（安全审计），再把升级后的站点拿到这里压缩、上传。顺序不要反：压缩后的产物是打包好的档案，不适合再拿去审计；没有完成安全升级的站点，建议不要直接用 TapePack 压缩上链。'],
        ['TapePack 收费吗？怎么收？', '压缩、分析全部免费。只有用「连接钱包上传」时收服务费：按这次上传帮你省下的链上费用的 20% 收取，封顶 $2，节省不到 $0.10 免费；增量更新按那次更新的节省额单独计算。上传前的交易计划里会列出收费明细；服务费并在「给临时钱包充值」那一笔里，不增加签名，全部文件写完才转给收款地址，中断或停止不收。服务费只从省下的钱里收，不会让你比不用 TapePack 多花钱。'],
        ['为什么钱包里扣的钱比交易计划里的多？', '那一笔是「给临时钱包充值」，不是最终花费。临时钱包要先拿到够付全部写入的 gas，所以充值额 = 交易计划里的链上费用 × 1.3（防止上传期间 gas 价上涨）+ 服务费 + 退款转账的手续费 + 少量缓冲。上传过程中临时钱包按实际用量逐笔付 gas，全部写完后，没用完的部分会自动退回你的钱包。完成页会分开显示实际花费、其中服务费和已退回的金额。如果上传中断，余额先留着给续传用，不想继续可以随时点「退回余额」。'],
        ['上传中断了怎么办？续传会多收钱吗？', '不用从头来。上传中断时，已经写上链的部分会保留，临时钱包里的余额和写入授权也都留着：页面会先自动续传两次，仍不成功就点「继续上传」，从断点接着写（写了一半的文件从中断的那一块继续），不需要再充值或授权。不想继续了，点「退回余额」把剩余的钱退回你的钱包；直接关掉页面也不会丢：下次打开页面时顶部会提醒，可一键退回到当初付款的钱包；超过 2 小时没再用，会在下次打开页面时自动退回。收费方面：已写入部分花掉的链上 gas 不会退，但续传时也不会再付第二次；服务费只在全部文件写完后收一次，中断、停止不收，续传完成也不会重复收。授权 2 小时后失效，超过时间再继续需要重新确认一次授权；余额不够时会请你补一次。'],
        ['我的文件会传到你们的服务器吗？', '不会。压缩全部在你的浏览器里完成。TapePack 本身就整站部署在 DeWEB 上：每一个文件都存在链上，任何人都能按站点名逐字节读出、核对 SHA-256，每次更新都是一笔可追溯的链上交易。没有后端服务器，也就没有接收文件的地方——没有黑盒，透明可审查。页面不收集任何使用数据：没有统计脚本、没有 cookie、没有第三方请求。'],
        ['省多少是怎么算的？', '费用由两部分组成：数据大小（每字节约 216 gas）和文件数量（每个文件约 7.7 万 gas 的固定开销）。TapePack 压缩体积、合并小文件，两部分一起降。gas 是链上的计费单位，按当时的 gas 价格和币价折算成钱，以实际交易为准。'],
        ['已经在链上的站点能用吗？', '能。输入站点地址读取链上文件，压缩后只重传变化的部分。'],
        ['网站要经常更新迭代，用 TapePack 还划算吗？', '划算，而且越常更新越明显。第一次上传后，再选同一个容器上传会自动比对链上内容，只把这次变化的文件压成一个很小的增量包追加上链，没变的部分原样留在链上、不再重传——实测多页示例站改一个页面，只需上传约 3.5 KB（整站约 68 KB）。不用 TapePack 时，Vite、React 等构建工具每次发布都会生成新文件名，往往要重传一大批文件、每个文件都单独付一笔交易费；用 TapePack，这些变化合并压缩后只需寥寥几笔交易。比对链上内容时只读文字类的小文件，图片等大文件靠索引判断，不用整站下载，准备更新也快。旧版本累积的过期内容超过一半、或增量包超过 8 个时，会自动整体重新打包一次，保持打开速度。每次更新的服务费都按那一次的节省额单独计算；改动很小、没省到钱时不收。'],
        ['压缩后打开会变慢吗？', '不会，图片多的站点还会更快。链上网站慢在一次次读链（每读一个文件都要多家节点核对，公共节点上约 1 秒），而不是解压。压缩后会按站点体量自动选加载策略：图片多的站点让页面先出来、图片随后补上，首屏档案直接放进引导页，模拟读链时首屏从 7 秒缩到 1.3 秒；几 KB 的小站本来读链就少，这些调整要多花 10% 以上的 gas，就优先省钱。结果页会写明这次用了哪种策略。'],
        ['支持哪些网站？单个 HTML 页面、Vue、React 都可以吗？', '都可以。单个 HTML 页面直接拖进来就能压缩；多页站点每个页面都能单独打开。Vue、React 等框架用 Vite 等工具构建后，把构建产物目录（如 dist/）拖进来即可，懒加载路由、组件样式、图片都已在 Vue 3 和 React 19 的真实项目上验证。前端路由在浏览器扩展和网关里可正常跳转；TapeKit 网页查看器只显示首页，这是查看器本身的限制。'],
        ['单个文件超过 8 MB 怎么办？整站最大能多大？', '链上单个文件上限约 8.4 MB（每块 24 KB × 350 块）。TapePack 会把超过 7.8 MB 的文件（如大型 wasm、视频）自动切成多片分别上链，打开时在浏览器里拼回原文件，网站代码不用改；已在 9 MB 的 wasm 工具站上验证。整站上限 64 MB（压缩前），压缩后的档案也会自动分成多个不超过 8.4 MB 的卷。另外，压缩后超过 32 MB 或 2,000 个文件时，TapeKit 网页查看器打不开（它要先读完整站），浏览器扩展和网关按需读取，不受影响。'],
      ],
      ctaA: '按下 ', ctaB: '，', ctaC: '开始省钱。',
      docs: '文档', bench: '基准报告',
      close: '关闭', connectTitle: '连接钱包', connectArrow: '连接 →',
      confirmA: '请在 ', confirmB: ' 中确认连接…',
      namePh: '[名字].tape', walletWord: '钱包', walletN: (n) => '[钱包 ' + n + ']',
      // —— 部署 ——
      dpTitle: '交付 · 直接上链', dpSideB: '主钱包只确认 2 笔 · 断点可续', dpStepsAria: '上链步骤',
      dpSteps: ['连接钱包', '链与容器', '交易计划', '上传', '完成'],
      detectedN: (n) => '检测到 ' + n + ' 个浏览器钱包', detectedNone: '没有检测到浏览器钱包',
      wcSub: '手机钱包扫码（币安、OKX 等）', noWc: '没有配置 WalletConnect projectId（VITE_WC_PROJECT_ID），暂时只能用浏览器扩展钱包。', wcSandbox: '扫码连接在当前预览里用不了（预览不能保存连接状态）。请在网关打开本站：https://1-2-344.tapekit.org/ ，或使用插件钱包。',
      pickWallet: '选择一个钱包', keyNote: '你钱包的私钥不会离开钱包，本站只请求你确认交易。上传时会在本机生成一个临时钱包代为逐笔写入：它只能改这个容器的网站文件，授权 2 小时后自动失效；它的钥匙加密保存在本机（用于中途关页面后找回余额），写完即退回余额并删除。',
      connectedAs: (a, n) => '已连接 · ' + a + ' · ' + n,
      pickChainH2: '选择链与容器', chainAria: '链', boxAria: '容器', l2Note: 'L2 · 含 L1 数据费',
      boxNotOpened: '未开通：容器还没付开通费，不能写入', boxLive: (d) => '已公开 · 有效期至 ' + d, boxOpened: '已开通，未公开（可以上传，访客暂时打不开）',
      scanning: (c) => '正在扫描你在 ' + c + ' 上持有的电路…', scanProg: (cpu, p) => '核对持有的电路编号…（处理器 ' + cpu + '，' + p + '）',
      scanFail: (m) => '扫描失败：' + m + '（可以按站点名添加）', noBoxes: (c) => '没有找到你在 ' + c + ' 上持有的电路容器。',
      notHolderFixed: '当前钱包不是这个站点容器的持有人，换成持有人钱包再上传。', notHolder: (name, h) => name + ' 的持有人不是当前钱包（' + h + '）',
      rescan: '刷新', addByName: '按站点名添加', addBtn: '添加',
      diffNote: '容器里已有 TapePack 站点时自动比对，只传变化的文件。', makePlan: '生成交易计划 →',
      recoverText: (a, addr) => '上次上传有 ' + a + ' 留在临时钱包 ' + addr + '。', recoverBtn: '找回',
      recovering: '正在退回临时钱包余额…', recovered: (a) => '已退回 ' + a, dust: '余额不足以支付转账手续费，已清理', recoverFail: '退回失败：',
      planHead: '交易计划', planBaseStart: '正在读取链上现有档案…', planBase: (p) => '正在读取链上现有档案：' + p, planDiff: '正在与链上逐个比对…',
      planFail: '生成计划失败', replan: '重新生成',
      planH2: (n, g) => n + ' 笔写入交易，' + g + ' gas', planSame: '链上已是最新，无需上传。',
      colFile: '文件', colChunks: '分块', colGas: '预估 Gas', colFee: '费用', total: '合计',
      opFallback: (p) => '设置回退页 ' + p, opRemove: (p) => '删除 ' + p,
      incNote: (c, r, d) => '增量更新：站点里 ' + c + ' 个文件有变化' + (r ? '、删除 ' + r + ' 个' : '') + '，只传增量卷 d' + d + '。',
      dotKept: (n, list) => '链上 ' + n + ' 个点开头目录里的文件（' + list + '）保留不删：它们是给其他程序直接读取的（如 .well-known），打包不会产出这类文件。',
      skippedN: (n) => n + ' 个文件与链上一致，跳过。',
      rmLeft: (n, list) => '同时删除链上多余的 ' + n + ' 个文件（' + list + '）',
      startSign: '开始上传 ▶', incDiff: 'diff',
      sigHead: '上传进度', confirmedOf: '个文件已确认', sigRunning: '上传中', sigPaused: '已暂停', sigDone: '已完成', sigStopping: '正在停止…',
      sigPlan: '0 / 2', sigCount: (n) => n + ' / 2',
      rowFund: (a) => '给临时钱包充值' + (a ? ' ' + a : ''), rowAuth: '授权临时钱包写入 2 小时',
      stSign: '请在钱包中确认…', stWrite: (i, n) => '写入中 · 第 ' + i + ' / ' + n + ' 块', stDone: '已确认', stSkip: '不需要（余额足够 / 授权仍有效）',
      stRejected: '钱包拒绝了签名', stFail: '失败', stMaybe: '如需要',
      rejected: '钱包拒绝了签名', opBusy: '上一轮还有交易在链上排队，等一两分钟它们落定后再点「继续上传」。', runFail: '上传中断：',
      runKeep: '已写入的部分保留在链上；临时钱包的余额和写入授权都还在。点「继续上传」从断点接着写，不用再充值或授权；不想继续了点「退回余额」。',
      runKeepNoBal: '已写入的部分保留在链上。点「继续上传」会先与链上比对，只传剩下的部分（写了一半的文件从断点续传）。',
      autoRetrying: (n) => '正在自动续传（第 ' + n + ' / 2 次）…', refundBtn: '退回余额',
      resumeNote: (l) => '续传：' + l + '。', resumeItem: (p, k) => p + ' 从第 ' + k + ' 块接着写',
      retryBtn: '继续上传', stopBtn: '停止（当前这笔确认后）', refunding: (a) => '退回剩余 ' + a + ' 到你的钱包…',
      doneTitle: '站点已上链。', doneStopped: '已停止，部分文件已上链。', copy: '复制', copied: '已复制站点地址', copiedGw: '已复制网关链接', copyFail: '复制失败，请手动选择地址',
      spentLabel: '实际花费', savedLabel: '比原样上传省（已扣服务费）', txLabel: '交易', txsN: (n) => n + ' 笔 ↗', refundedNote: (a) => '已退回 ' + a,
      share: '分享', openTapeKit: '在 TapeKit 中打开',
      verifyOk: '✓ 读链复核：上传的文件与本地一致', verifyBad: (l) => '✗ 读链复核不一致：' + l,
      nextTip: '下次更新选同一个容器，只重传变化的部分，再省一次。',
      sumAria: '本次部署', sumArtifacts: '产物', sumChain: '链', sumTarget: '目标', sumFee: '费用', sumSig: '主钱包确认',
      backBtn: '← 上一步',
      // —— 服务费 ——
      fullRepack: '整体重新打包：按最新格式重传全部文件，并删除旧版本的卷（打开更快、清掉过期内容；这一次的上传费用更高）',
      feeHead: '收费明细', feeModeFull: '按本次节省额计', feeModeDelta: '增量更新 · 单独计费',
      feeRaw: '原样上传（不用 TapePack）', feeRawDelta: (n) => '原样上传变化的 ' + n + ' 个文件', feePacked: '用 TapePack 上传', feePackedDelta: '用 TapePack 只传增量',
      feeSaved: '本次节省', feeLine: (cap, min) => '服务费 = 节省额 × 20%（封顶 $' + cap + '，节省不到 $' + min.toFixed(2) + ' 免费）',
      feeFree: '免费', feeCapped: '已封顶', feeChain: '链上费用（交易计划合计）', feeTotal: '预估合计',
      feeNote: (to) => '服务费并入「给临时钱包充值」那一笔，不增加签名；全部文件写完后由临时钱包转给 ' + to + '，可在区块浏览器查到。上传中断或停止不收取。费用为估算。',
      feeNoteFree: '本次节省不到 $0.10，不收服务费。费用为估算，以实际交易为准。',
      feeNoteWaived: '没有取到实时币价，本次不收服务费。',
      leftText: (a, c) => '上次上传有 ' + a + ' 留在临时钱包（' + c + '）。', leftHint: '重新选择同一个站点上传会从断点继续；不再上传就退回。超过 2 小时不用会在下次打开页面时自动退回。',
      refundTo: (a) => '退回到 ' + a, refundConnect: '连接钱包后退回', refunding2: '退回中…',
      leftAuto: (a, to) => '上次上传留在临时钱包的 ' + a + ' 已自动退回到 ' + to + '。', leftDone: (a, to) => '已退回 ' + a + ' 到 ' + to + '。',
      priceLive: (c, p, src) => c + ' 实时价 ' + p + '（' + src + '）。', priceSrc: { oracle: 'Chainlink 链上预言机', coingecko: 'CoinGecko', okx: 'OKX', binance: 'Binance' }, priceSnapshot: (c, p) => c + ' 按快照价 ' + p + ' 折算（未取到实时价，美元金额仅供参考）。',
      feeHint: '连接钱包上传时，按本次节省额的 20% 收服务费（封顶 $2，节省不到 $0.10 免费）；没省钱就不收。',
      rowSvc: (a) => '服务费 ' + a, svcWait: '全部文件写完后收取', svcSending: '转给收款地址…', svcNot: '未收取', svcFailed: '转账未成功，未收取（随余额一起退回）',
      sumSvc: '服务费', doneFee: '其中服务费', feeCheckFail: '服务费核对未通过（收款地址或金额异常），已停止，请刷新页面后重试。',
      // —— 工作台 ——
      chooseDir: '选择文件夹', chooseZip: '选择 zip', dropDrag: '松手，插入磁带', reading: '正在读取文件…',
      dropNote: '本地处理，不上传服务器 · 单文件 >8.4 MB 自动分片 · 整站上限 64 MB',
      tooBig: (s) => '整站超出上限：' + s + '（上限 64 MB）。最大的 5 个文件：',
      viewerWarn: (size, n) => '压缩后 ' + size + ' · ' + n + ' 个文件，超过 TapeKit 预览查看器的整站预读上限（32 MB / 2,000 个文件）：查看器打不开，浏览器扩展和网关可以正常访问。',
      errNoIndex: '没找到根目录的 index.html。请选择构建产物目录（如 dist/），或根目录含 index.html 的 zip。',
      errPacked: '这已经是 TapePack 压缩过的产物（含 .tpk），不用再压缩，可以直接上链。', errEmpty: '没有读到文件。', errRead: '读取失败', errPack: '压缩失败',
      anaTitle: '压缩前分析',
      anaSum: (n, size, multi, worker) => n + ' 个文件 · ' + size + ' · 入口 index.html · ' + (multi ? '多页' : '单页') + ' · ' + (worker ? '含 Worker' : '无 Worker'),
      anaEntry: '入口', willPrune: '将剪枝', keptTag: '保留', keepIt: '保留',
      moreFiles: (n) => '…另有 ' + n + ' 个较小的文件', lessFiles: '收起 ▴',
      rawLine: (g) => '不压缩直接上链 · ' + g + ' gas',
      anaHint: '没被页面引用的文件（README、source map 等）不会上链；确实需要的，勾「保留」。',
      externalWarn: (ids) => '页面里有 TapeOut 生态数据节点（' + ids + '）。TapeBrowser 等程序会直接读取链上原始页面里的这些节点，压缩后它们就读不到了。这类配置站点建议不压缩，原样上传。',
      suspectWarn: (n, b) => '有 ' + n + ' 个文件（' + b + '）没找到引用，占了整站大半。这通常说明站点用自己的方式加载资源（比如压缩过的资源清单），剪掉会导致网站打不开，所以默认全部保留。', suspectTag: '未找到引用 · 已保留', forcePrune: '我确认这些文件没用，仍然剪掉', unforcePrune: '撤销，全部保留',
      pngAuto: (n) => '图片：' + n + ' 张 PNG / WebP 会自动无损压缩（画质不变）', lossyJpeg: 'JPEG 图片有损压缩', lossyJpegNote: '默认只做无损优化（PNG 无损重压）。勾选后 JPEG 以质量 78 重新编码，肉眼几乎看不出差别；带拍摄方向或色彩配置文件的照片会跳过。',
      prevBtn: '用我站点里的图片看效果 →', prevLoading: '正在生成对比…', prevAgain: '再看一次对比 →', prevLine: (p, a, b, pct) => '以 ' + p + ' 为例：' + a + ' → ' + b + '（−' + pct + '%）', prevNone: '站点里的 JPEG 都带拍摄方向或广色域色彩信息，有损压缩会跳过它们，勾不勾结果都一样。', prevErr: '生成对比失败：',
      prevTitle: '有损压缩效果对比', prevOrig: '原图', prevLossy: '有损压缩后', prevHint: '左右拖动分界线对比。差别通常要放大到 100% 才看得出来。', prevFull100: '放大到 100%', prevFit: '适应窗口', prevSlider: '对比分界线位置',
      packBtn: '▶ 压缩', reselect: '重新选择',
      packingTitle: '压缩中', stPrune: '剪枝', stCode: '压缩代码', stImage: '图片优化', stArchive: '生成档案', stVerify: '校验',
      pruneN: (n) => '−' + n + ' 文件', pruneNone: '无需剪枝', noGain: '已是最小', skip: '跳过', curVol: '当前体积',
      resDone: '压缩完成', lossless: '✓ 无损压缩', resSaved: '体积节省', direct: '直接上传', filesN: (n) => n + ' 个文件',
      chainSave: (c) => c + ' 上约省', costPending: '正在查询三链费用…', gasLess: 'Gas',
      stratLabel: '加载策略：',
      stratOn: { embed: (p) => '首屏档案内嵌进引导页，打开时少读一次链（多 ' + p + ' gas）', lazy: (p) => '图片 / 懒加载页面延后读取，页面先出来（多 ' + p + ' gas）' },
      stratNames: { embed: '首屏档案内嵌', lazy: '图片延后读取' }, stratAnd: '、',
      stratCost: (n, p) => '小站，省钱优先——这个站点本来读链就少，' + n + '要多花 ' + p + ' 的 gas，没有开启',
      stratNone: '已是最省 gas 的布局：这个站点没有能明显加快首屏的调整',
      signUpload: '连接钱包上传 →',
      artifacts: (n) => '上链文件 ' + n + ' 个', another: '换一个站点',
      adLocating: '正在定位站点…', adPacking: '正在压缩…', autoDetected: '自动识别', adStopBtn: '停止', adSwitch: '换一个 RPC',
      adRead: (n, t, size, chain) => '已取 ' + n + ' / ' + t + ' 个文件 · ' + size + ' · ' + chain,
      adGot: (n, t) => '已取 ' + n + ' / ' + t, adResume: '从断点重试', adContinue: '从断点继续',
      adErr: {
        invalid: ['地址格式无效', '需要 0x 开头的 40 位十六进制地址，或 xxx.tape 站点名。'],
        notFound: ['未找到站点', '三条链的 SiteRegistry 中都没有这个站点。检查拼写，或改用容器地址。'],
        rpc: ['RPC 超时', '节点没有响应。已读取的文件会保留，重试时从断点继续。'],
        stopped: ['已停止', '已读取的文件会保留，可以从断点继续。'],
        tooBig: ['站点超出上限', (s) => '链上站点共 ' + s + '，超过 64 MB 上限。'],
        noIndex: ['无法压缩', '链上没有根目录 index.html。'],
        pack: ['压缩失败', '链上文件已读取，但压缩没有完成'],
      },
      adNoGain: '这个站点已经很小，用 TapePack 重新上传省不了钱。',
      adDetail: '压缩明细', adSrcHead: (n, s) => '现在链上的文件 ' + n + ' 个 · ' + s, adPrunedN: (n, s) => '其中 ' + n + ' 个未被引用（' + s + '），不再上链', adSuspectN: (n, s) => n + ' 个文件（' + s + '）没找到引用，可能由站点自己加载，已全部保留',
      adPrunedTag: ' · 剪枝', adOutHead: (n, s) => '用 TapePack 上链的文件 ' + n + ' 个 · ' + s, adTapeTitle: '这个站点已经用 TapePack 压缩过',
      adTapeLine: (n, size, chain, name) => name + ' · ' + chain + ' · 链上 ' + n + ' 个文件 · ' + size,
      adTapeHint: '更新时拖入新版本，上传时自动只传变化的部分。', adTapeGo: '去压缩新版本 →',
      grp: { loader: '自解压入口：浏览器原生解压，无需外壳支持', page: '页面入口：几百字节，让这个页面可以直接打开', shared: '共享引导脚本：各页面入口共用', text: '文本档案：HTML / JS / CSS 合并后 gzip', stored: '存储档案：图片、字体、wasm 等原样保存', lazyText: '延后档案（懒加载路由）：首屏不等它，用到时再取', lazyStored: '延后档案（图片 / 媒体）：页面先出来，图片随后补上', embedded: '；首屏档案已内嵌，打开时少读一次链', base: '首屏档案（内嵌）：各页面入口共用，与引导脚本同一轮读取；更新网站时通常不变' },
    };
    const en = {
      homeAria: 'TapePack home', xAria: 'Contact @thewhoChen on X (opens in a new tab)', navAria: 'Main navigation', idxAria: 'Section index', langLabel: 'Language', footAria: 'Footer',
      nav: ['Steps', 'Try it', 'How it works', 'FAQ'],
      connect: 'Connect wallet', walletMenuAria: 'Wallet connected, open menu', disconnect: 'Disconnect', start: '▶ Compress now', seeSave: 'See your savings', logTitle: 'Changelog', logBtn: 'Changelog', logLatest: 'Latest', verAria: (v) => 'Version ' + v + ', view changelog',
      h1a: 'Smaller size, fewer files, ', h1b: 'lower fees.',
      subA: 'On-chain upload fees depend on ', subB: 'data size', subC: ' and ', subD: 'file count', subE: ' — TapePack cuts both.',
      bigA: 'Lower storage costs make it practical to upload ', bigB: 'large DeWEB apps', bigC: ' entirely on-chain.',
      cassetteAria: 'Cassette illustration: single-page app, 96.0 KB original, 18.9 KB compressed', tapeLabel: 'spa.tpk — single-page app',
      ledLabel: 'Average fee savings for DeWEB apps', ledAria: '50% to 80%', ledEx: 'Sample · single-page app: 96.0 KB → 18.9 KB, 6 files → 2, fees −80.2%',
      secHow: 'Steps', howH2: 'Three steps to go on-chain.',
      steps: [['Drop in your site', 'A folder or zip — it stays on your computer.'], ['Compress in one click', 'Lossless, with results in seconds.'], ['Connect wallet & upload', 'Just confirm in your wallet.']],
      orig: 'Original', packed: 'Compressed', txDone: '2 transactions · uploaded',
      trust: ['Runs locally in your browser', 'Lossless compression', 'No changes to your site'],
      secTry: 'Try it now', local: 'Files never leave your device', tryH2: 'Try your site.', entryAria: 'Entry',
      // —— Hand it to AI (MCP) ——
      mcpEyebrow: 'Or · hand it to AI', heroMcp: 'Hand it to AI',
      mcpH3: 'Let AI pack and deploy it.',
      mcpLead: 'Rather not do it yourself? Copy one prompt and send it to your AI coding tool (Codex, Claude Code, Cursor…): it packs, quotes and deploys for you — you just confirm twice in your wallet.',
      mcpS1t: 'Copy the prompt', mcpS1d: 'Click the button on the right to copy a ready-made message.',
      mcpS2t: 'Paste it to your AI', mcpS2d: 'Open your AI coding tool in your website project and send it. If TapePack isn’t installed, the AI installs it; if it can’t, it gets your files ready and tells you to upload them on this page.',
      mcpS3t: 'Pick a plan, confirm in your wallet', mcpS3d: 'The AI tells you what it costs and lets you pick a plan; then an authorization page opens — confirm twice with the wallet that holds the site, and you’re on-chain.',
      mcpPromptHead: 'Prompt', mcpCopyPrompt: 'Copy prompt', mcpCopied: 'Copied ✓', mcpCopyFail: 'Couldn’t copy — open “See what the prompt says” below, select it and copy manually',
      mcpPromptSub: 'Paste it to your AI as is — no edits needed.', mcpShowPrompt: 'See what the prompt says',
      mcpPrompt: 'Use TapePack to compress this project\'s website and deploy it to DeWEB on-chain. I\'m not very technical — guide me step by step and ask me only when I need to decide.\n\n'
        + '1. Check whether you have the tapepack MCP tools (tapepack_deploy etc.). If not, install them: in Claude Code run claude mcp add tapepack -s user -- npx -y @tapepack/mcp; in other AI tools add {"command": "npx", "args": ["-y", "@tapepack/mcp"]} to the MCP config. Then tell me how to restart the session.\n'
        + '2. I decide which on-chain site to deploy to — don\'t guess: ask me for the site name (e.g. 1.2.344). If I don\'t remember it, ask for the wallet address that holds the site and use tapepack_sites to list them for me to pick.\n'
        + '3. Find the build output directory to deploy (contains index.html, e.g. dist/); build the project first if it needs building.\n'
        + '4. Get a quote with tapepack_deploy first (no confirm). If it offers two plans — incremental upload and full re-upload — explain in plain words what each costs, how they differ and which you recommend, and let me choose.\n'
        + '5. Only deploy after I confirm (confirm=true with the plan I chose). An authorization page opens in my browser; I confirm two transactions with the wallet that holds the site: topping up a temporary wallet (incl. the service fee) and authorizing it to write for 2 hours.\n'
        + '6. Follow up with tapepack_deploy_status and tell me the progress and the final result (on-chain address, cost, service fee, read-back check).\n\n'
        + 'If you don\'t support MCP (or can\'t install it), don\'t send me to a terminal: get the website ready (the build output folder with index.html at its root) and tell me where that folder is; then tell me to open https://1-2-344.tapekit.org/#try , drag the folder in (or click “Choose folder”), and after compression click “Connect wallet & upload” and confirm with the wallet that holds the site as the page guides.\n\n'
        + 'My site name: (optional, e.g. 1.2.344 — leave blank to be asked)\n\n'
        + 'Never ask me for a private key or seed phrase.',
      tabUpload: 'Choose site files', tabAddr: 'Test your site',
      dropTitle: 'Drop your site folder or zip here', dropSub: 'Compressed in your browser — see your savings right away.', chooseFiles: 'Choose files',
      addrTitle: 'Already on-chain? See how much TapePack can save you.', addrLabel: 'Site name or container address', addrPh: 'xxx.tape or 0x…', addrSubmit: 'See your savings →', loading: 'Reading on-chain files…',
      resHead: 'Savings', resChain: 'BNB Chain · auto-detected', resH3: 'Re-upload with TapePack and save', fee: 'Fees', approx: 'About',
      current: 'Current on-chain version', curSize: '96.0 KB · 6 files', withTp: 'With TapePack', newSize: '18.9 KB · 2 files',
      deployOn: 'Connect wallet & re-upload →', deployOff: 'Connect wallet & re-upload →', deployNote: 'Estimate — actual transactions may vary',
      secWorks: 'How it works', worksH2: 'Compress first, then upload.',
      w1t: 'Your site', w1d: 'HTML, JS, CSS and images, dropped in as-is.',
      w2v: 'Prune · Merge · gzip', w2t: 'Compressed in your browser', w2d: 'Unused files are dropped; the rest is bundled and compressed losslessly.',
      archive: '.tpk archive', w3t: 'Only the archive goes on-chain', w3d: 'A ~3 KB loader page plus the compressed archive.',
      w4t: 'Unpacked on open', w4d: 'The browser decompresses it natively — the page looks exactly the same.',
      fA: 'Upload fee ≈ ', fB: 'data size', fC: ' × price per byte + ', fD: 'file count', fE: ' × fixed cost per file',
      fNote: '≈216 gas per byte · ≈77,000 gas extra per file (per 24 KB chunk) · gas is the chain’s billing unit, converted to money at the current gas price and token price · L2s add an L1 data fee',
      secFaq: 'FAQ',
      faqs: [
        ['Will compression break my site?', 'No. Compression is lossless and the output runs directly on TapeKit.'],
        ['What do I need to do before compressing?', 'First complete the “security upgrade” (security audit) in TapeCode, then bring the upgraded site here to compress and upload. Keep this order: the compressed output is a packed archive and isn’t meant to be audited afterwards. We recommend not compressing and uploading a site that hasn’t been through the security upgrade.'],
        ['Does TapePack charge? How?', 'Compression and analysis are free. Only “Connect wallet & upload” has a service fee: 20% of the on-chain fees this upload saves you, capped at $2 and free if you save under $0.10; incremental updates are charged separately on that update’s savings. The plan shows a full fee breakdown before you upload. The fee is part of the “fund temporary wallet” confirmation (no extra signature) and is only sent after every file is written — nothing is charged if the upload is interrupted or stopped. The fee only ever comes out of what you save.'],
        ['Why did my wallet send more than the plan shows?', 'That transaction funds the temporary wallet — it isn’t the final cost. The temporary wallet needs enough to pay gas for every write up front, so it’s funded with the plan’s on-chain fees × 1.3 (in case gas prices rise during the upload) + the service fee + the fee for the refund transfer + a small buffer. During the upload it pays the actual gas of each write, and once everything is written, whatever is left is returned to your wallet automatically. The done page shows what you actually spent, the service fee and the amount returned. If the upload is interrupted, the balance is kept for resuming; you can “Return balance” any time.'],
        ['What if the upload is interrupted? Does resuming cost more?', 'You don’t start over. Everything already written stays on-chain, and the temporary wallet keeps its balance and write access: the page first resumes automatically twice; if it still fails, click “Continue upload” to pick up where it stopped (a half-written file continues from the chunk where it stopped) — no new funding or authorization. If you don’t want to continue, “Return balance” sends what’s left back to your wallet; closing the page loses nothing either — the next visit shows a reminder at the top with one-click return to the wallet that paid; if unused for over 2 hours, it’s returned automatically the next time you open the page. Costs: gas spent on what was already written isn’t refunded, but you never pay for it twice; the service fee is charged once, only after every file is written — nothing on interruption or stop, and no double charge after resuming. Authorization expires after 2 hours, so continuing later needs one more authorization; if the balance runs short you’ll be asked to top up once.'],
        ['Are my files sent to your servers?', 'No. Everything is compressed in your browser. TapePack itself is deployed entirely on DeWEB: every file lives on-chain, anyone can read it byte for byte by site name and check its SHA-256, and every update is a traceable on-chain transaction. There is no backend server, so there is nowhere for your files to go — no black box, fully transparent and auditable. The page collects no usage data at all: no analytics script, no cookies, no third-party requests.'],
        ['How are the savings calculated?', 'Fees have two parts: data size (≈216 gas per byte) and file count (≈77,000 gas fixed cost per file). TapePack shrinks the data and merges small files, cutting both. Gas is the chain’s billing unit, converted to money at the current gas price and token price; actual transactions may vary.'],
        ['Does it work for sites already on-chain?', 'Yes. Enter the site address to read its on-chain files; after compression, only the parts that changed are re-uploaded.'],
        ['My site changes often — is TapePack still worth it?', 'Yes, and the more often you update, the more it pays off. After the first upload, uploading to the same container again compares against what’s on-chain and appends only this update’s changed files as one small compressed delta; everything unchanged stays on-chain and isn’t re-uploaded — changing one page of the multi-page sample site uploads about 3.5 KB (the whole site is about 68 KB). Without TapePack, build tools like Vite and React produce new file names on every release, so you often re-upload a batch of files and pay a separate transaction for each; with TapePack those changes are merged and compressed into just a few transactions. Preparing an update is quick too: only small text files are read back from the chain, while images and other large files are checked by index instead of downloading the whole site. When outdated content from old versions exceeds half, or there are more than 8 deltas, the site is automatically repacked once to keep it fast to open. Each update’s service fee is based on that update’s own savings; tiny changes that save nothing are free.'],
        ['Will the site open slower after compression?', 'No — and image-heavy sites get faster. On-chain sites are slow because of chain reads (every file is cross-checked by several nodes, about a second each on public nodes), not because of decompression. After compressing, TapePack picks a loading strategy for the site: image-heavy sites show the page first and fill images in after, with the first-screen archive inside the loader page — in a simulated chain read the first screen went from 7 s to 1.3 s. Tiny sites need few chain reads anyway and these tweaks would add 10%+ gas, so they stay cost-first. The result page says which strategy was used.'],
        ['What sites are supported? Single HTML pages, Vue, React?', 'All of them. Drop in a single HTML page and it compresses as-is; in multi-page sites every page opens on its own. For Vue, React and other frameworks, build with Vite or similar and drop in the output folder (e.g. dist/) — lazy-loaded routes, component styles and images are verified on real Vue 3 and React 19 apps. Client-side routing works in the browser extension and gateways; the TapeKit web viewer shows only the home page, a limitation of the viewer itself.'],
        ['What about files over 8 MB? How large can a site be?', 'A single on-chain file is capped at about 8.4 MB (350 chunks × 24 KB). TapePack automatically splits files over 7.8 MB (large wasm, video…) into parts uploaded separately, and the browser reassembles them on open — no changes to your code; verified on a tool site with a 9 MB wasm. A site can be up to 64 MB before compression, and the compressed archive is split into volumes of at most 8.4 MB each. Note that over 32 MB or 2,000 files after compression, the TapeKit web viewer can’t open the site (it reads the whole site first); the browser extension and gateways read on demand and are unaffected.'],
      ],
      ctaA: 'Press ', ctaB: ',', ctaC: 'start saving.',
      docs: 'Docs', bench: 'Benchmarks',
      close: 'Close', connectTitle: 'Connect wallet', connectArrow: 'Connect →',
      confirmA: 'Confirm the connection in ', confirmB: '…',
      namePh: '[name].tape', walletWord: 'your wallet', walletN: (n) => '[Wallet ' + n + ']',
      // —— Deploy ——
      dpTitle: 'Deliver · on-chain', dpSideB: 'Only 2 wallet confirmations · resumable', dpStepsAria: 'Deploy steps',
      dpSteps: ['Wallet', 'Chain & container', 'Plan', 'Upload', 'Done'],
      detectedN: (n) => n + ' browser wallet' + (n > 1 ? 's' : '') + ' detected', detectedNone: 'No browser wallet detected',
      wcSub: 'Scan with a mobile wallet (Binance, OKX…)', noWc: 'WalletConnect projectId (VITE_WC_PROJECT_ID) is not configured — use a browser extension wallet for now.', wcSandbox: 'Scan-to-connect doesn’t work in this preview (it can’t keep the connection). Open this site on the gateway: https://1-2-344.tapekit.org/ — or use a browser extension wallet.',
      pickWallet: 'Choose a wallet', keyNote: 'Your wallet’s private key never leaves your wallet — this site only asks you to confirm transactions. For the upload it creates a temporary wallet on this device that writes for you: it can only change this container’s site files and its authorization expires after 2 hours. Its key is stored encrypted on this device (so a leftover balance can be recovered if the page closes mid-upload) and is deleted once the balance is returned.',
      connectedAs: (a, n) => 'Connected · ' + a + ' · ' + n,
      pickChainH2: 'Choose chain & container', chainAria: 'Chain', boxAria: 'Container', l2Note: 'L2 · incl. L1 data fee',
      boxNotOpened: 'Not opened: the opening fee hasn’t been paid, so it can’t be written', boxLive: (d) => 'Public · paid until ' + d, boxOpened: 'Opened, not public (you can upload; visitors can’t open it yet)',
      scanning: (c) => 'Scanning the circuits you hold on ' + c + '…', scanProg: (cpu, p) => 'Checking circuit IDs… (processor ' + cpu + ', ' + p + ')',
      scanFail: (m) => 'Scan failed: ' + m + ' (add one by site name)', noBoxes: (c) => 'No circuit containers held by this wallet on ' + c + '.',
      notHolderFixed: 'This wallet doesn’t hold the site’s container. Switch to the holder’s wallet to upload.', notHolder: (name, h) => name + ' is held by another wallet (' + h + ')',
      rescan: 'Refresh', addByName: 'Add by site name', addBtn: 'Add',
      diffNote: 'If the container already has a TapePack site, only the changed files are uploaded.', makePlan: 'Build the plan →',
      recoverText: (a, addr) => a + ' from your last upload is still in temporary wallet ' + addr + '.', recoverBtn: 'Recover',
      recovering: 'Returning the temporary wallet balance…', recovered: (a) => 'Returned ' + a, dust: 'Balance too small to cover the transfer fee — cleared', recoverFail: 'Recovery failed: ',
      planHead: 'Plan', planBaseStart: 'Reading the archive already on-chain…', planBase: (p) => 'Reading the on-chain archive: ' + p, planDiff: 'Comparing with on-chain files…',
      planFail: 'Couldn’t build the plan', replan: 'Try again',
      planH2: (n, g) => n + ' write transactions, ' + g + ' gas', planSame: 'Already up to date on-chain — nothing to upload.',
      colFile: 'File', colChunks: 'Chunks', colGas: 'Est. gas', colFee: 'Fee', total: 'Total',
      opFallback: (p) => 'Set fallback ' + p, opRemove: (p) => 'Remove ' + p,
      incNote: (c, r, d) => 'Incremental update: ' + c + ' site files changed' + (r ? ', ' + r + ' removed' : '') + ' — only delta volume d' + d + ' is uploaded.',
      dotKept: (n, list) => n + ' on-chain file' + (n > 1 ? 's' : '') + ' in dot-folders (' + list + ') will be kept: other programs read them directly (e.g. .well-known), and packing never produces them.',
      skippedN: (n) => n + ' files already match on-chain and are skipped.',
      rmLeft: (n, list) => 'Also remove ' + n + ' leftover on-chain files (' + list + ')',
      startSign: 'Start upload ▶', incDiff: 'diff',
      sigHead: 'Upload progress', confirmedOf: 'files confirmed', sigRunning: 'Uploading', sigPaused: 'Paused', sigDone: 'Done', sigStopping: 'Stopping…',
      sigPlan: '0 / 2', sigCount: (n) => n + ' / 2',
      rowFund: (a) => 'Fund the temporary wallet' + (a ? ' ' + a : ''), rowAuth: 'Authorize it to write for 2 hours',
      stSign: 'Confirm in your wallet…', stWrite: (i, n) => 'Writing · chunk ' + i + ' / ' + n, stDone: 'Confirmed', stSkip: 'Not needed (balance enough / still authorized)',
      stRejected: 'Rejected in wallet', stFail: 'Failed', stMaybe: 'If needed',
      rejected: 'The wallet rejected the signature', opBusy: 'Transactions from the last round are still queued on-chain — wait a minute or two for them to settle, then click “Continue upload”.', runFail: 'Upload interrupted: ',
      runKeep: 'Everything written so far stays on-chain, and the temporary wallet keeps its balance and write access. “Continue upload” picks up where it stopped — no new funding or authorization. Don’t want to continue? Use “Return balance”.',
      runKeepNoBal: 'Everything written so far stays on-chain. “Continue upload” re-checks the chain and uploads only what’s left (half-written files resume from where they stopped).',
      autoRetrying: (n) => 'Resuming automatically (attempt ' + n + ' of 2)…', refundBtn: 'Return balance',
      resumeNote: (l) => 'Resuming: ' + l + '.', resumeItem: (p, k) => p + ' from chunk ' + k,
      retryBtn: 'Continue upload', stopBtn: 'Stop (after the current one)', refunding: (a) => 'Returning ' + a + ' to your wallet…',
      doneTitle: 'Your site is on-chain.', doneStopped: 'Stopped — some files are on-chain.', copy: 'Copy', copied: 'Site address copied', copiedGw: 'Gateway link copied', copyFail: 'Couldn’t copy — select the address manually',
      spentLabel: 'Spent', savedLabel: 'Saved vs. as-is (after fee)', txLabel: 'Transactions', txsN: (n) => n + ' ↗', refundedNote: (a) => a + ' returned',
      share: 'Share', openTapeKit: 'Open in TapeKit',
      verifyOk: '✓ Read-back check: uploaded files match', verifyBad: (l) => '✗ Read-back mismatch: ' + l,
      nextTip: 'Next time, pick the same container — only the changes are uploaded, saving again.',
      sumAria: 'This deployment', sumArtifacts: 'Output', sumChain: 'Chain', sumTarget: 'Target', sumFee: 'Fee', sumSig: 'Wallet confirmations',
      backBtn: '← Back',
      // —— Service fee ——
      fullRepack: 'Repack the whole site: re-upload everything in the latest format and remove the old version’s volumes (faster to open, clears outdated content; this upload costs more)',
      feeHead: 'Fee breakdown', feeModeFull: 'Based on this upload’s savings', feeModeDelta: 'Incremental update · charged separately',
      feeRaw: 'Uploading as-is (without TapePack)', feeRawDelta: (n) => 'Uploading the ' + n + ' changed files as-is', feePacked: 'Uploading with TapePack', feePackedDelta: 'TapePack delta only',
      feeSaved: 'You save', feeLine: (cap, min) => 'Service fee = 20% of savings (max $' + cap + ', free under $' + min.toFixed(2) + ' saved)',
      feeFree: 'Free', feeCapped: 'capped', feeChain: 'On-chain fees (plan total)', feeTotal: 'Estimated total',
      feeNote: (to) => 'The fee is included in the “fund temporary wallet” confirmation — no extra signature. After every file is written, the temporary wallet sends it to ' + to + ', visible on the block explorer. Nothing is charged if the upload is interrupted or stopped. Figures are estimates.',
      feeNoteFree: 'This upload saves under $0.10, so there is no service fee. Estimates only; actual transactions may vary.',
      feeNoteWaived: 'Couldn’t get a live token price, so no service fee is charged this time.',
      leftText: (a, c) => a + ' from your last upload is still in a temporary wallet (' + c + ').', leftHint: 'Upload the same site again to resume where it stopped, or return it. Balances unused for over 2 hours are returned automatically the next time you open this page.',
      refundTo: (a) => 'Return to ' + a, refundConnect: 'Connect wallet to return', refunding2: 'Returning…',
      leftAuto: (a, to) => a + ' left in a temporary wallet from your last upload was returned to ' + to + ' automatically.', leftDone: (a, to) => 'Returned ' + a + ' to ' + to + '.',
      priceLive: (c, p, src) => c + ' live price ' + p + ' (' + src + ').', priceSrc: { oracle: 'Chainlink on-chain oracle', coingecko: 'CoinGecko', okx: 'OKX', binance: 'Binance' }, priceSnapshot: (c, p) => c + ' converted at snapshot price ' + p + ' (no live price; USD figures are indicative only).',
      feeHint: 'Uploading via your wallet charges 20% of the savings as a service fee (max $2, free under $0.10 saved) — no savings, no fee.',
      rowSvc: (a) => 'Service fee ' + a, svcWait: 'Charged after all files are written', svcSending: 'Sending to the fee address…', svcNot: 'Not charged', svcFailed: 'Transfer failed — not charged (returned with the balance)',
      sumSvc: 'Service fee', doneFee: 'Service fee', feeCheckFail: 'Service fee check failed (unexpected address or amount). Stopped — reload the page and try again.',
      // —— Workbench ——
      chooseDir: 'Choose folder', chooseZip: 'Choose zip', dropDrag: 'Let go to load the tape', reading: 'Reading files…',
      dropNote: 'Processed locally, never uploaded · files over 8.4 MB are split automatically · 64 MB per site',
      tooBig: (s) => 'Site is too large: ' + s + ' (limit 64 MB). The 5 largest files:',
      viewerWarn: (size, n) => 'Compressed to ' + size + ' · ' + n + ' files — over the TapeKit preview viewer’s whole-site limit (32 MB / 2,000 files). The viewer can’t open it; the browser extension and gateways can.',
      errNoIndex: 'No index.html at the root. Choose your build output folder (e.g. dist/), or a zip with index.html at its root.',
      errPacked: 'This is already TapePack output (it contains .tpk files) — no need to compress again; upload it as-is.', errEmpty: 'No files were read.', errRead: 'Could not read the files', errPack: 'Compression failed',
      anaTitle: 'Before compression',
      anaSum: (n, size, multi, worker) => n + ' files · ' + size + ' · entry index.html · ' + (multi ? 'multi-page' : 'single page') + ' · ' + (worker ? 'uses Workers' : 'no Workers'),
      anaEntry: 'entry', willPrune: 'will be pruned', keptTag: 'kept', keepIt: 'Keep',
      moreFiles: (n) => '…plus ' + n + ' smaller files', lessFiles: 'Show less ▴',
      rawLine: (g) => 'Uploaded as-is · ' + g + ' gas',
      anaHint: 'Files no page references (README, source maps…) stay off-chain. Tick “Keep” for any you need.',
      externalWarn: (ids) => 'This page has TapeOut data nodes (' + ids + '). Programs such as TapeBrowser read these nodes straight from the raw on-chain page, and won’t find them once the site is compressed. For config sites like this, upload the files as-is instead.',
      suspectWarn: (n, b) => n + ' files (' + b + ') have no references we can find — most of the site. That usually means the site loads assets its own way (e.g. a compressed asset list), and dropping them would break it, so they are all kept.', suspectTag: 'no reference found · kept', forcePrune: 'I’m sure they’re unused — drop them anyway', unforcePrune: 'Undo, keep them all',
      pngAuto: (n) => 'Images: ' + n + ' PNG / WebP image' + (n > 1 ? 's' : '') + ' will be recompressed losslessly, automatically (no quality change)', lossyJpeg: 'Lossy JPEG compression', lossyJpegNote: 'By default only lossless optimization runs (PNGs are recompressed losslessly). When ticked, JPEGs are re-encoded at quality 78, visually near-identical; photos with an orientation tag or color profile are skipped.',
      prevBtn: 'Preview with an image from my site →', prevLoading: 'Building the comparison…', prevAgain: 'Compare again →', prevLine: (p, a, b, pct) => 'e.g. ' + p + ': ' + a + ' → ' + b + ' (−' + pct + '%)', prevNone: 'Every JPEG on your site has an orientation tag or wide-gamut color profile, so lossy compression skips them all — ticking it changes nothing.', prevErr: 'Couldn’t build the comparison: ',
      prevTitle: 'Lossy compression, side by side', prevOrig: 'Original', prevLossy: 'Lossy', prevHint: 'Drag the divider to compare. Differences usually only show at 100% zoom.', prevFull100: 'Zoom to 100%', prevFit: 'Fit to window', prevSlider: 'Comparison divider position',
      packBtn: '▶ Compress', reselect: 'Choose again',
      packingTitle: 'Compressing', stPrune: 'Prune', stCode: 'Minify code', stImage: 'Optimize images', stArchive: 'Build archive', stVerify: 'Verify',
      pruneN: (n) => '−' + n + ' files', pruneNone: 'nothing to prune', noGain: 'already minimal', skip: 'skipped', curVol: 'Current size',
      resDone: 'Done', lossless: '✓ Lossless', resSaved: 'Size saved', direct: 'Upload as-is', filesN: (n) => n + ' files',
      chainSave: (c) => 'Saved on ' + c, costPending: 'Fetching fees on three chains…', gasLess: 'Gas',
      stratLabel: 'Loading strategy: ',
      stratOn: { embed: (p) => 'first-screen archive embedded in the loader page, one less chain read on open (+' + p + ' gas)', lazy: (p) => 'images / lazy pages read later, the page shows first (+' + p + ' gas)' },
      stratNames: { embed: 'embedding the first-screen archive', lazy: 'deferring images' }, stratAnd: ' and ',
      stratCost: (n, p) => 'small site, cost first — it needs few chain reads anyway, and ' + n + ' would add ' + p + ' gas, so it is off',
      stratNone: 'already the cheapest layout: nothing here would noticeably speed up the first screen',
      signUpload: 'Connect wallet & upload →',
      artifacts: (n) => n + ' on-chain files', another: 'Try another site',
      adLocating: 'Locating the site…', adPacking: 'Compressing…', autoDetected: 'auto-detected', adStopBtn: 'Stop', adSwitch: 'Switch RPC',
      adRead: (n, t, size, chain) => 'Fetched ' + n + ' / ' + t + ' files · ' + size + ' · ' + chain,
      adGot: (n, t) => 'Fetched ' + n + ' / ' + t, adResume: 'Retry from checkpoint', adContinue: 'Resume from checkpoint',
      adErr: {
        invalid: ['Invalid address', 'Enter a 0x-prefixed 40-character hex address, or a site name like xxx.tape.'],
        notFound: ['Site not found', 'None of the three chains’ SiteRegistry has this site. Check the spelling, or use the container address.'],
        rpc: ['RPC timed out', 'The node didn’t respond. Files already fetched are kept; a retry resumes from there.'],
        stopped: ['Stopped', 'Files already fetched are kept; you can resume from there.'],
        tooBig: ['Site too large', (s) => 'The on-chain site is ' + s + ', over the 64 MB limit.'],
        noIndex: ['Can’t compress', 'There is no index.html at the site root.'],
        pack: ['Compression failed', 'The on-chain files were fetched, but compression didn’t finish'],
      },
      adNoGain: 'This site is already small — re-uploading with TapePack won’t save money.',
      adDetail: 'Compression details', adSrcHead: (n, s) => n + ' files on-chain now · ' + s, adPrunedN: (n, s) => n + ' unreferenced (' + s + ') stay off-chain', adSuspectN: (n, s) => n + ' files (' + s + ') have no references we can find — likely loaded by the site itself, so all are kept',
      adPrunedTag: ' · pruned', adOutHead: (n, s) => n + ' files to upload with TapePack · ' + s, adTapeTitle: 'This site is already compressed with TapePack',
      adTapeLine: (n, size, chain, name) => name + ' · ' + chain + ' · ' + n + ' files on-chain · ' + size,
      adTapeHint: 'To update, drop in the new version — only the changed parts are uploaded.', adTapeGo: 'Compress the new version →',
      grp: { loader: 'Self-extracting entry: native browser decompression, no shell support needed', page: 'Page entry: a few hundred bytes so this page opens directly', shared: 'Shared loader script used by every page entry', text: 'Text archive: HTML / JS / CSS merged and gzipped', stored: 'Stored archive: images, fonts, wasm kept as-is', lazyText: 'Deferred archive (lazy routes): the first screen does not wait for it; fetched when needed', lazyStored: 'Deferred archive (images / media): the page shows first, images fill in after', embedded: '; first-screen archive embedded, one less chain read on open', base: 'First-screen archive (embedded): shared by every page entry and read together with the loader; usually unchanged when you update' },
    };
    return { zh, en };
  }
  componentDidMount() {
    guardWindowDrop();
    window.addEventListener('keydown', this._onKey);
    this._dp.mount();
    // 实时币价：拿到后重算页面上的美元金额
    onPrices(() => this.forceUpdate());
    refreshPrices();
    // ?e2e=1：自动用示例站点跑一遍压缩，结果写到 window.__tapepackE2E（自动化检查用）
    if (new URLSearchParams(location.search).get('e2e')) this._wb.demo().then(() => this.state.wb.phase === 'analyzed' && this._wb.pack());
    try { document.documentElement.lang = this.state.lang === 'en' ? 'en' : 'zh-CN'; } catch (err) {}
    this._onScroll = () => {
      if (this._raf) return;
      this._raf = requestAnimationFrame(() => {
        this._raf = 0;
        this._frame();
        let active = 'top';
        for (const id of ['how', 'try', 'works', 'faq']) {
          const el = document.getElementById(id);
          if (el && el.getBoundingClientRect().top < 200) active = id;
        }
        const se = document.scrollingElement || document.documentElement;
        const max = Math.max(1, se.scrollHeight - window.innerHeight);
        const prog = Math.min(100, Math.round((se.scrollTop / max) * 100));
        if (active !== this.state.active || prog !== this.state.prog) this.setState({ active, prog });
      });
    };
    window.addEventListener('scroll', this._onScroll, { passive: true });
    this._onScroll();
    // 带锚点打开（如 …/#try、AI 提示词里的上传入口）：段落是渲染后才有的，浏览器自带的锚点跳转那时找不到目标——渲染完再滚过去；
    // 字体加载后排版会变，再对准一次。用 instant：页面设了平滑滚动，开头的数字动画逐帧重渲染会把平滑滚动打断
    const anchor = decodeURIComponent(location.hash.slice(1));
    if (/^[\w-]+$/.test(anchor)) {
      const go = () => document.getElementById(anchor)?.scrollIntoView({ block: 'start', behavior: 'instant' });
      requestAnimationFrame(go);
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => setTimeout(go, 50));
    }
    this._onResize = () => { this._m = null; this._onScroll(); };
    window.addEventListener('resize', this._onResize);
    this._mt = setTimeout(() => { this._m = null; this._onScroll(); }, 1500);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { this._m = null; this._onScroll(); });
    this._reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    this._tween('cnt', 1600);
  }
  _tween(key, dur) {
    this._tw = this._tw || {};
    if (this._tw[key]) cancelAnimationFrame(this._tw[key]);
    // 页面不可见时 requestAnimationFrame 暂停（如读链期间切到别的标签页），直接给终值，回来时数字已正确
    if (this._reduce || document.hidden) { this.setState({ [key]: 1 }); return; }
    const start = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - start) / dur);
      this.setState({ [key]: t });
      this._tw[key] = t < 1 ? requestAnimationFrame(step) : 0;
    };
    this._tw[key] = requestAnimationFrame(step);
  }
  componentWillUnmount() {
    window.removeEventListener('keydown', this._onKey);
    window.removeEventListener('scroll', this._onScroll);
    if (this._raf) cancelAnimationFrame(this._raf);
    if (this._t) clearTimeout(this._t);
    if (this._wt) clearTimeout(this._wt);
    if (this._mt) clearTimeout(this._mt);
    if (this._lt) clearTimeout(this._lt);
    window.removeEventListener('resize', this._onResize);
    Object.values(this._tw || {}).forEach((id) => id && cancelAnimationFrame(id));
  }
  // —— 章节索引：测量字母宽度与首屏字标位置 ——
  _measure(idx, heroSpans, vw, vh) {
    const titles = this._titleDefs.map((d) => {
      let acc = 0;
      const letters = Array.prototype.slice.call(idx.querySelectorAll('span[data-t="' + d.i + '"]')).map((sp) => {
        const w = sp.offsetWidth, c = acc + w / 2;
        acc += w;
        return { sp, c };
      });
      return { letters, W: acc, sec: document.getElementById(d.id), a: idx.querySelector('a[data-hit="' + d.i + '"]') };
    });
    heroSpans.forEach((sp) => { sp.style.transform = ''; sp.style.color = ''; });
    const fixed = Array.prototype.slice.call(idx.querySelectorAll('span[data-t="0"]'));
    const h1 = document.getElementById('tpWord');
    const hk = h1 ? 30 / parseFloat(window.getComputedStyle(h1).fontSize) : 0.25;
    const sy = window.scrollY;
    let acc = 0;
    const hero = heroSpans.map((sp, j) => {
      const r = sp.getBoundingClientRect();
      const w = r.width * hk, c = acc + w / 2;
      acc += w;
      const col = (window.getComputedStyle(sp).color.match(/\d+/g) || [17, 17, 17]).slice(0, 3).map(Number);
      return { sp, fx: fixed[j], cx: r.left + r.width / 2, cy: r.top + r.height / 2 + sy, c, col };
    }).filter((h) => h.fx);
    this._m = { vw, vh, titles, hero, heroW: acc, hk, heroA: idx.querySelector('a[data-hit="0"]') };
  }
  // —— 每帧：刻度尺 + 章节索引（只改已有元素的 transform / 颜色） ——
  _frame() {
    if (performance.now() - this._t0 < 1400) return;
    const vw = window.innerWidth, vh = window.innerHeight, sy = window.scrollY;
    const docH = document.documentElement.scrollHeight;
    const rl = this._rl || (this._rl = document.querySelector('[data-ruler-root]'));
    const idx = this._idx || (this._idx = document.querySelector('[data-idx-root]'));
    const rulerOn = !!rl && window.getComputedStyle(rl).display !== 'none';
    const idxOn = !!idx && window.getComputedStyle(idx).display !== 'none';
    const RH = rulerOn ? rl.clientHeight : 0;
    const heroSpans = Array.prototype.slice.call(document.querySelectorAll('#tpWord > span')).filter((sp) => sp.getClientRects().length > 0);
    if (idxOn && (!this._m || this._m.vw !== vw || this._m.vh !== vh)) this._measure(idx, heroSpans, vw, vh);
    const m = idxOn ? this._m : null;
    const tops = m ? m.titles.map((T) => (T.sec ? T.sec.getBoundingClientRect().top : vh * 2)) : [];

    if (rulerOn) {
      // 支持滚动时间线的浏览器由 CSS 驱动（与滚动同帧，不抖）；这里的 transform 只作为兜底
      const track = rl.querySelector('[data-r="track"]'), head = rl.querySelector('[data-r="head"]');
      const max = Math.max(1, docH - vh);
      track.style.height = docH + 'px';
      if (this._rmax !== max) { rl.style.setProperty('--tp-max', max + 'px'); this._rmax = max; }
      if (this._rrh !== RH) { rl.style.setProperty('--tp-rh', RH + 'px'); this._rrh = RH; }
      track.style.transform = 'translate3d(0,' + (-sy - 57).toFixed(1) + 'px,0)';
      head.style.transform = 'translate3d(0,' + ((sy / max) * RH).toFixed(1) + 'px,0)';
    }
    if (!m) {
      if (this._heroMoved) {
        heroSpans.forEach((sp) => { sp.style.transform = ''; sp.style.color = ''; sp.style.visibility = ''; });
        this._heroMoved = false;
      }
      this._m = null;
      return;
    }

    const clamp = (x) => Math.max(0, Math.min(1, x));
    const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const lerp = (a, b, t) => a + (b - a) * t;
    const mixA = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));
    const rgb = (c) => 'rgb(' + c.map((v) => Math.round(v)).join(',') + ')';
    const INK = [17, 17, 17], BG = [239, 238, 234], OR = [240, 77, 18];
    const FADE = mixA(BG, INK, 0.38), PASS = mixA(BG, INK, 0.6);
    const FONT = 30, SL = 0.45, SV = 0.6, SS = 0.45, LS = 17;
    const xR = vw - 72, y0 = 82, N = m.titles.length;
    const big = (k) => y0 + k * LS + 22;
    const small = (k) => y0 + k * LS + 8;

    // 进度：首屏字标按滚动距离逐字飞出；各章节按竖排字母到达顶部的位置逐字归位
    const nH = m.hero.length;
    const hq = m.hero.map((h, j) => ease(clamp((sy - 20 - (nH - 1 - j) * 24) / 300)));
    const A = [hq.reduce((a, b) => a + b, 0) / (nH || 1)];
    const tq = m.titles.map((T, k) => {
      const base = tops[k] + 160, yStart = big(k + 1) + 240;
      const qs = T.letters.map((L) => ease(clamp((yStart - (base - L.c * SV)) / 120)));
      A[k + 1] = qs.reduce((a, b) => a + b, 0) / (qs.length || 1);
      return qs;
    });
    const sY = (k) => lerp(big(k), small(k), A[k + 1] || 0);
    const sS = (k) => lerp(1, SS, A[k + 1] || 0);
    const sC = (k) => mixA(OR, PASS, A[k + 1] || 0);

    // 首屏字标：未起飞时显示页面里的原字；一起飞就换成固定层的同款字母（停在右上角时不随滚动抖动）
    const s0 = sS(0), y0c = sY(0), c0 = sC(0);
    let hx0 = 1e9, hx1 = -1e9;
    m.hero.forEach((h, j) => {
      const e = hq[j];
      if (e <= 0) { h.sp.style.visibility = ''; h.fx.style.opacity = '0'; return; }
      const tx = xR - (m.heroW - h.c) * s0;
      const px = lerp(h.cx, tx, e), py = lerp(h.cy - sy, y0c, e), sc = lerp(1, m.hk * s0, e);
      h.fx.style.transform = 'translate3d(' + px.toFixed(1) + 'px,' + py.toFixed(1) + 'px,0) translate(-50%,-50%) scale(' + sc.toFixed(4) + ')';
      h.fx.style.color = rgb(mixA(h.col, c0, e));
      h.fx.style.opacity = '1';
      h.sp.style.visibility = 'hidden';
      hx0 = Math.min(hx0, px); hx1 = Math.max(hx1, px);
    });
    this._heroMoved = true;
    if (m.heroA) {
      const on = A[0] > 0.9, hh = FONT * s0;
      m.heroA.style.left = (on ? hx0 - hh / 2 : 0) + 'px';
      m.heroA.style.top = (on ? y0c - hh / 2 : 0) + 'px';
      m.heroA.style.width = (on ? hx1 - hx0 + hh : 0) + 'px';
      m.heroA.style.height = (on ? hh : 0) + 'px';
    }

    // 各章节：右下待播 → 右缘竖排（随段落上移）→ 逐字归位到右上叠放
    m.titles.forEach((T, k) => {
      const top = tops[k], base = top + 160, slot = k + 1;
      const s = sS(slot), ys = sY(slot), col = sC(slot);
      const yl = vh - 34 - (N - 1 - k) * 18;
      let x0 = 1e9, x1 = -1e9, y1 = 1e9, y2 = -1e9;
      T.letters.forEach((L, j) => {
        const t1 = ease(clamp((vh + 40 - top) / 200 - j * 0.04));
        const q = tq[k][j];
        const lx = xR - (T.W - L.c) * SL, vx = vw - 30, vy = base - L.c * SV, fx = xR - (T.W - L.c) * s;
        const px = lerp(lerp(lx, vx, t1), fx, q), py = lerp(lerp(yl, vy, t1), ys, q);
        const rot = lerp(lerp(0, -90, t1), 0, q), sc = lerp(lerp(SL, SV, t1), s, q);
        L.sp.style.transform = 'translate3d(' + px.toFixed(1) + 'px,' + py.toFixed(1) + 'px,0) translate(-50%,-50%) rotate(' + rot.toFixed(1) + 'deg) scale(' + sc.toFixed(3) + ')';
        L.sp.style.color = rgb(mixA(FADE, col, q));
        L.sp.style.opacity = '1';
        const half = (FONT * sc) / 2;
        x0 = Math.min(x0, px - half); x1 = Math.max(x1, px + half); y1 = Math.min(y1, py - half); y2 = Math.max(y2, py + half);
      });
      if (T.a) { T.a.style.left = x0 + 'px'; T.a.style.top = y1 + 'px'; T.a.style.width = (x1 - x0) + 'px'; T.a.style.height = (y2 - y1) + 'px'; }
    });
  }
  renderVals() {
    const s = this.state;
    const x = this._D[s.lang] || this._D.zh;
    const INK = '#111111', BG = '#EFEEEA', OR = '#F04D12';
    const ease = (t) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

    const setLang = (code) => () => {
      if (code === s.lang) return;
      this.setState({ lang: code });
      try { window.localStorage.setItem('tp-lang', code); } catch (err) {}
      try { document.documentElement.lang = code === 'en' ? 'en' : 'zh-CN'; } catch (err) {}
      if (this._lt) clearTimeout(this._lt);
      this._lt = setTimeout(() => { if (this._onScroll) this._onScroll(); }, 60);
    };
    const langs = [{ code: 'zh', label: '中' }, { code: 'en', label: 'EN' }]
      .map((g) => { const on = g.code === s.lang; return { ...g, on, pick: setLang(g.code), bg: on ? INK : 'transparent', fg: on ? BG : INK }; });

    const navItems = ['how', 'try', 'works', 'faq']
      .map((id, i) => { const on = id === s.active; return { id, label: x.nav[i], href: '#' + id, bg: on ? INK : 'transparent', fg: on ? BG : INK }; });

    const howSteps = ['drop', 'pack', 'sign'].map((kind, i) => ({
      no: '0' + (i + 1), title: x.steps[i][0], desc: x.steps[i][1],
      isDrop: kind === 'drop', isPack: kind === 'pack', isSign: kind === 'sign',
    }));

    const setTab = (tab) => () => this.setState({ tab });
    const tryTabs = [{ id: 'upload', label: x.tabUpload }, { id: 'addr', label: x.tabAddr }]
      .map((t) => { const on = t.id === s.tab; return { ...t, on, pick: setTab(t.id), bg: on ? INK : 'transparent', fg: on ? BG : INK }; });

    // 交给 AI：复制提示词（安装 MCP 的说明也在提示词里，用户不用自己装）
    const mcpCopy = (key, text) => async () => {
      // 链上版本跑在 TapeKit 的沙箱框架里，剪贴板 API 可能被禁：退回临时文本框 + execCommand('copy')；
      // 都不行就提示手动复制（展开提示词后点一下即全选）
      let ok = false;
      try { await navigator.clipboard.writeText(text); ok = true; } catch (err) {
        try {
          const ta = document.createElement('textarea');
          ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
          document.body.appendChild(ta); ta.select();
          ok = document.execCommand('copy');
          ta.remove();
        } catch (e) { ok = false; }
      }
      this.setState({ mcpCopied: ok ? key : 'fail' });
      clearTimeout(this._mcpT);
      this._mcpT = setTimeout(() => this.setState({ mcpCopied: '' }), 2400);
    };
    const mcpLabel = (key, idle) => (s.mcpCopied === key ? x.mcpCopied : idle);

    const faqs = x.faqs.map((f, i) => {
      const open = s.faq === i;
      return { q: f[0], a: f[1], open, sign: open ? '−' : '+', signBg: open ? OR : 'transparent', toggle: () => this.setState({ faq: open ? -1 : i }) };
    });

    const dp = this._dp;
    const wl = s.walletList || [];
    const walletName = s.wal?.name || (s.walletIdx === -2 ? 'WalletConnect' : wl[s.walletIdx]?.name) || x.walletWord;
    const chainShort = { bnb: 'BNB', xlayer: 'X Layer', base: 'Base' }[s.dp.chain];
    // 部署的项目：压缩工作台的结果，或「测试你的站点」读回并压缩的结果（容器已定）
    const wbProject = () => s.wb.res && { name: s.wb.name, outputs: s.wb.res.outputs, prepared: s.wb.res.prepared, report: s.wb.res.report, rawFiles: s.wb.files };
    const adProject = () => {
      const t = this._ad.target();
      return t && { name: t.name, outputs: t.res.outputs, prepared: t.res.prepared, report: t.res.report, rawFiles: t.res.files, fixed: { chainKey: t.chainKey, container: t.container, name: t.name, byName: t.byName } };
    };
    const isAddr = s.tab === 'addr';
    const wb = this._wb;
    return {
      ...wbVals(this, x, wb),
      ...adVals(this, x, this._ad),
      adToggleDetail: this._ad.toggleDetail,
      // 换站点 / 重新选择 / 载入新站点时收起上传面板（面板里是上一个站点的计划；上传进行中不收）
      wbDragOver: wb.dragOver, wbDragLeave: wb.dragLeave, wbDrop: (e) => { dp.close(); wb.drop(e); }, wbPickDir: (e) => { dp.close(); wb.pickDir(e); }, wbPickZip: (e) => { dp.close(); wb.pickZip(e); },
      wbPack: wb.pack, wbReset: () => { dp.close(); wb.reset(); }, wbToggleArt: wb.toggleArt,
      x, langs, navItems, howSteps, tryTabs, faqs,
      mcpCopyPrompt: mcpCopy('prompt', x.mcpPrompt), mcpBtnPrompt: mcpLabel('prompt', x.mcpCopyPrompt),
      mcpOpen: s.mcpOpen, mcpTogglePrompt: () => this.setState({ mcpOpen: !s.mcpOpen }), mcpShowLabel: (s.mcpOpen ? '▾ ' : '▸ ') + x.mcpShowPrompt,
      mcpFail: s.mcpCopied === 'fail',
      trust: x.trust,
      heroLetters: 'TAPEPACK'.split('').map((c) => ({ c })),
      idxTitles: this._titleDefs.map((d) => ({ ...d, href: '#' + d.id, letters: d.label.split('').map((c) => ({ c })) })),
      ticks: this._ticks,
      odo: String(Math.max(0, Math.min(100, s.prog))).padStart(3, '0').split('').map((d) => ({ y: -Number(d) + 'em' })),
      rulerMove: this._rulerMove, rulerLeave: this._rulerLeave, rulerDown: this._rulerDown, rulerUp: this._rulerUp,
      isUpload: s.tab === 'upload', isAddr,
      showResult: isAddr && s.ad.phase === 'done',
      addr: s.addr,
      addrShown: s.addr.trim() || x.namePh,
      onAddr: (e) => this.setState({ addr: e.target.value }),
      goUpload: setTab('upload'),
      goAddr: setTab('addr'),
      check: (e) => { dp.close(); this._ad.start(e); }, // 重新「看看能省多少」时收起上传面板
      checkKey: onEnter((e) => { dp.close(); this._ad.start(e); }),
      adStop: this._ad.stop, adResume: this._ad.resume, adSwitchRpc: this._ad.switchRpc,
      ...dpVals(this, x, dp),
      walletOff: s.wallet !== 'on',
      walletOn: s.wallet === 'on',
      walletOpen: s.walletOpen,
      walletMenu: s.walletMenu,
      walletName,
      walletAddr: s.wal ? s.wal.account.slice(0, 6) + '…' + s.wal.account.slice(-4) : '',
      walletChain: chainShort,
      walletChainFull: dp.chainName(),
      walletDetected: wl.length ? x.detectedN(wl.length) : x.detectedNone,
      walletErrText: s.walletErr === 'nowc' ? x.noWc : s.walletErr === 'wcsandbox' ? x.wcSandbox : s.walletErr,
      wcOk: !WC_BLOCKED, wcBlockedText: WC_BLOCKED ? x.wcSandbox : '',
      isConnecting: s.wallet === 'connecting',
      notConnecting: s.wallet !== 'connecting',
      wallets: wl.map((w, i) => ({ name: w.name, ini: w.name.slice(0, 2), icon: w.icon, hasIcon: !!w.icon, noIcon: !w.icon, pick: () => dp.connect(i) })),
      connectWC: dp.connectWC,
      appVersion: APP_VERSION,
      verAria: x.verAria(APP_VERSION),
      logNew: s.logNew,
      logOpen: s.logOpen,
      logList: CHANGELOG.map((r, i) => { const t = s.lang === 'en' ? r.en : r.zh; return { v: r.v, date: r.date, latest: i === 0, title: t.title, items: t.items.map((it) => ({ t: it })) }; }),
      openLog: this._openLog,
      closeLog: this._closeLog,
      logRef: this._logRef,
      openWallet: () => this.setState({ walletOpen: true, walletMenu: false, walletErr: '' }),
      closeWallet: () => this.setState({ walletOpen: false, wallet: s.wallet === 'connecting' ? null : s.wallet }),
      toggleWalletMenu: () => this.setState({ walletMenu: !s.walletMenu }),
      disconnect: dp.disconnect,
      deployLabel: s.wallet === 'on' ? x.deployOn : x.deployOff,
      deploy: () => { const p = adProject(); if (p) dp.open(p); },
      wbDeploy: () => { const p = wbProject(); if (p) dp.open(p); },
      deployNote: x.deployNote,
      dpClose: dp.close, dpRescan: () => dp.scan(true), dpCanRescan: !s.dp.fixed && !!s.wal && !s.dp.scanning, dpNotFixed: !s.dp.fixed,
      dpAddBox: dp.addBox, dpAddBoxKey: onEnter(dp.addBox), dpSetManual: dp.setManual, dpToPlan: () => dp.goStep(2), dpReplan: () => dp.goStep(2),
      dpToggleRm: dp.toggleRm, dpToggleFull: dp.toggleFull, dpStart: dp.start, dpStop: dp.stop, dpRetry: dp.retry, dpRecoverGo: dp.recover,
      dpCopy: dp.copy, dpShare: dp.share,
      ledA: Math.round(50 * ease(s.cnt)),
      ledB: Math.round(80 * ease(s.cnt)),
      resPct: s.ad.res ? (Math.max(0, s.ad.res.report.gasEstimate.savedPct) * ease(s.res)).toFixed(1) : '0.0',
      progScale: (s.prog / 100).toFixed(3),
    };
  }
}

mount(Component);
