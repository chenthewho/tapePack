// 生成 5 类基准测试站（确定性，随机种子固定；产物 gitignore，按需重建）。
//   node scripts/gen-fixtures.mjs          → test/sites/<name>/
//
// 类型覆盖：
//   landing 展示站：多页 + 共享 CSS + 少量 JS + SVG/PNG，混入 README 与孤儿图片（测剪枝）
//   spa     单页应用：入口 + ~800KB 生成式 JS bundle + 100KB CSS + JSON 数据（测文本压缩）
//   media   重媒体：sharp 生成的真实 PNG/JPEG/WebP 若干（测存储组与图片优化）
//   tool    工具站：Web Worker + 9MB wasm（随机字节，测 JS 字符串引用、分片、多卷）
//   docs    文档站：10 页 HTML + 大量未引用 md/设计源稿（测剪枝极限）

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITES = path.join(ROOT, 'test/sites');

// 可复现随机
let seed = 42;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const randBytes = (n) => new Uint8Array(n).map(() => (rnd() * 256) | 0);
const enc = new TextEncoder();
const w = (dir, p, data) => {
  fs.mkdirSync(path.join(SITES, dir, path.dirname(p)), { recursive: true });
  fs.writeFileSync(path.join(SITES, dir, p), data);
};
const wt = (dir, p, text) => w(dir, p, enc.encode(text));

fs.rmSync(SITES, { recursive: true, force: true });
fs.mkdirSync(SITES, { recursive: true });

// ---------- 1) landing 展示站 ----------
{
  const css = `
:root{--c:#2b5bb7}
body{font:16px/1.7 -apple-system,sans-serif;margin:0;color:#222}
header{background:linear-gradient(120deg,#264,--c);color:#fff;padding:60px 20px;text-align:center}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:16px;padding:24px;max-width:1080px;margin:0 auto}
.card{border:1px solid #e5e5e5;border-radius:12px;padding:20px}
.card img{width:100%;border-radius:8px}
footer{text-align:center;color:#999;padding:32px}
`.repeat(3);
  const js = `
document.querySelectorAll('.card').forEach((c, i) => {
  c.style.transitionDelay = (i * 40) + 'ms';
  c.addEventListener('click', () => c.classList.toggle('on'));
});
`.repeat(10);
  wt('landing', 'css/site.css', css);
  wt('landing', 'js/site.js', js);
  wt('landing', 'index.html', `<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>Acme 展示</title>
<link rel="stylesheet" href="css/site.css"><script defer src="js/site.js"></script></head>
<body><header><h1>Acme 产品展示</h1><p>为 DeWEB 而生的示例站点</p></header>
<div class="cards">
${['信号放大器', '相位整流器', '量子谐振腔', '磁通压缩机', '熵减散热器', '谐振天线'].map((n, i) => `
<div class="card"><img src="img/p${i}.svg" alt="${n}"><h3>${n}</h3><p>第 ${i + 1} 代产品，支持链上直连。</p></div>`).join('')}
</div>
<footer><a href="about.html">关于</a> · <a href="contact.html">联系</a></footer></body></html>`);
  wt('landing', 'about.html', `<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>关于</title><link rel="stylesheet" href="css/site.css"></head><body><header><h1>关于 Acme</h1></header><div class="cards"><div class="card"><p>一个演示用展示站。</p></div></div><footer><a href="index.html">首页</a></footer></body></html>`);
  wt('landing', 'contact.html', `<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>联系</title><link rel="stylesheet" href="css/site.css"></head><body><header><h1>联系我们</h1></header><div class="cards"><div class="card"><p>tape@example.tape</p></div></div><footer><a href="index.html">首页</a></footer></body></html>`);
  for (let i = 0; i < 6; i++) {
    wt('landing', `img/p${i}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="140"><defs><linearGradient id="g"><stop offset="0" stop-color="hsl(${i * 60},70%,55%)"/><stop offset="1" stop-color="hsl(${i * 60 + 40},70%,35%)"/></linearGradient></defs><rect width="240" height="140" rx="12" fill="url(#g)"/><text x="120" y="75" text-anchor="middle" fill="#fff" font-size="28">${i + 1}</text></svg>`);
  }
  // 未引用垃圾：README、孤儿图、设计源稿
  wt('landing', 'README.md', '# Acme\n' + '内部工程说明，不应上链。\n'.repeat(50));
  wt('landing', 'img/unused-hero.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
  wt('landing', 'design/draft.txt', '线框稿导出 '.repeat(200));
}

// ---------- 2) spa 单页应用 ----------
{
  // 生成式「构建产物」JS：真实感结构 + 高冗余（模块包装 + 重复模式）
  const modules = [];
  for (let m = 0; m < 40; m++) {
    const body = [];
    for (let s = 0; s < 30; s++) body.push(`  state[${m * 30 + s}] = compute(state[${m * 30 + s}], ${m}.${s});`);
    modules.push(`function mod${m}(state){\n${body.join('\n')}\n  return state;\n}\nregistry[${m}] = mod${m};`);
  }
  const bundle = `/*! app bundle v1.2.3 (built) */
var registry = {};
function compute(x, f){ return Math.round(x * f * 100 + 7) % 9973; }
${modules.join('\n\n')}
var state = Array.from({length: ${40 * 30}}, (_, i) => i * 3 % 101);
window.__run = () => { for (var i = 0; i < registry.length; i++) registry[i] && (state = registry[i](state)); return state.reduce((a, b) => a + b, 0); };
document.addEventListener('DOMContentLoaded', () => {
  var out = document.getElementById('out');
  out.textContent = '计算结果: ' + window.__run();
});
//# sourceMappingURL=app.js.map
`;
  wt('spa', 'index.html', `<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>SPA 计算台</title>
<link rel="stylesheet" href="assets/app.css"><script defer src="assets/app.js"></script></head>
<body><main><h1>SPA 计算台</h1><p id="out">加载中…</p><canvas id="cv" width="320" height="160"></canvas></main>
<script>document.getElementById('cv');fetch('assets/data.json').then(r=>r.json()).then(d=>{document.title=d.title;});</script></body></html>`);
  wt('spa', 'assets/app.js', bundle);
  const cssRules = [];
  for (let i = 0; i < 120; i++) cssRules.push(`.u${i}{color:hsl(${i * 3},60%,40%);margin:${i % 7}px;padding:${i % 5}px;border-radius:${i % 11}px}`);
  wt('spa', 'assets/app.css', `main{max-width:720px;margin:40px auto;padding:0 16px;font:16px/1.7 sans-serif}\n#cv{background:#f2f4f8;border-radius:8px}\n` + cssRules.join('\n'));
  wt('spa', 'assets/data.json', JSON.stringify({ title: 'SPA 计算台', items: Array.from({ length: 200 }, (_, i) => ({ id: i, name: `项-${i}`, score: (i * 37) % 1000 })) }));
  wt('spa', 'assets/app.js.map', JSON.stringify({ version: 3, sources: ['src/app.ts'], mappings: 'AAAA' + ',AAAA'.repeat(5000) }));
  wt('spa', 'README.md', '# SPA 工程\n构建：npm run build\n');
}

// ---------- 3) media 重媒体站 ----------
{
  wt('media', 'index.html', `<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>图库</title>
<style>body{margin:0;background:#111;color:#eee;font:15px/1.6 sans-serif}h1{padding:20px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px;padding:0 12px 24px}
img{width:100%;border-radius:6px;display:block}</style></head>
<body><h1>DeWEB 图库</h1><div class="grid">
${Array.from({ length: 14 }, (_, i) => `<img src="img/ph${i}.${i % 3 === 0 ? 'jpg' : i % 3 === 1 ? 'png' : 'webp'}" alt="photo ${i}" loading="lazy">`).join('')}
</div></body></html>`);
  for (let i = 0; i < 14; i++) {
    const kind = i % 3;
    // 噪点原始像素：熵接近真实照片，避免渐变图被压到失真（PNG 走高位熵、JPEG/WebP 正常有损量级）
    const W = 640 + (i % 4) * 80, H = 420;
    const raw = Buffer.alloc(W * H * 3);
    for (let p = 0; p < raw.length; p += 3) {
      const base = 60 + (i * 13) % 160;
      raw[p] = Math.min(255, base + ((rnd() * 70) | 0));
      raw[p + 1] = Math.min(255, base + ((rnd() * 60) | 0));
      raw[p + 2] = Math.min(255, 170 - base / 2 + ((rnd() * 70) | 0));
    }
    const img = sharp(raw, { raw: { width: W, height: H, channels: 3 } });
    if (kind === 0) w('media', `img/ph${i}.jpg`, await img.clone().jpeg({ quality: 82 }).toBuffer());
    else if (kind === 1) w('media', `img/ph${i}.png`, await img.clone().png({ compressionLevel: 6 }).toBuffer());
    else w('media', `img/ph${i}.webp`, await img.clone().webp({ quality: 80 }).toBuffer());
  }
  wt('media', 'README.md', '# 图库说明\n仅演示。\n');
}

// ---------- 4) tool 工具站（worker + wasm）----------
{
  wt('tool', 'index.html', `<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>链上哈希工坊</title>
<style>body{font:15px/1.7 sans-serif;max-width:720px;margin:32px auto;padding:0 16px}
button{font-size:15px;padding:8px 18px}#out{white-space:pre-wrap;background:#f6f6f6;padding:12px;border-radius:8px}</style>
<script type="module" src="app/main.js"></script></head>
<body><h1>链上哈希工坊</h1><p>Web Worker + WASM 演示（wasm 为随机占位字节，仅验证体积路径）。</p>
<button id="go">计算</button><div id="out">待命</div></body></html>`);
  wt('tool', 'app/main.js', `const w = new Worker(new URL('../assets/worker.js', import.meta.url));
document.getElementById('go').onclick = async () => {
  const out = document.getElementById('out');
  out.textContent = 'wasm 加载中…';
  w.postMessage({ cmd: 'hash', input: 'tapepack-benchmark' });
  w.onmessage = (e) => { out.textContent = 'worker 回应（含 wasm 字节数）：' + JSON.stringify(e.data); };
};`);
  // worker：实例化 wasm（随机占位），上报体积 —— 模拟 esbuild-wasm 类工作负载
  wt('tool', 'assets/worker.js', `self.onmessage = async (e) => {
  if (e.data.cmd !== 'hash') return;
  const bin = new Uint8Array(await (await fetch('./big.wasm')).arrayBuffer());
  let h = 2166136261;
  for (let i = 0; i < bin.length; i += 4096) h = (h ^ bin[i]) >>> 0;   // 伪哈希：抽样
  self.postMessage({ bytes: bin.length, sample: h, ok: true });
};`);
  w('tool', 'assets/big.wasm', randBytes(9 * 1024 * 1024 + 12345)); // 9MB+ → 触发分片
  wt('tool', 'assets/icon.png', await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#2b5bb7"/></svg>')).png().toBuffer());
  wt('tool', 'README.md', '# 哈希工坊\n构建产物说明。\n');
  wt('tool', 'design/spec.md', '# 设计稿\n内部资料 '.repeat(100));
}

// ---------- 5) docs 文档站 ----------
{
  const pages = ['快速开始', '安装', '配置', '命令行', '压缩策略', '分卷与分片', '增量更新', '费用模型', '常见问题', '路线图'];
  wt('docs', 'assets/doc.css', `body{font:16px/1.8 -apple-system,sans-serif;margin:0;color:#222}
nav{position:fixed;left:0;top:0;bottom:0;width:220px;background:#f4f6fa;padding:20px;overflow:auto}
main{margin-left:240px;padding:24px;max-width:720px}a{color:#2b5bb7;text-decoration:none}
h2{border-bottom:1px solid #eee;padding-bottom:8px}code{background:#eef;padding:2px 6px;border-radius:4px}`.repeat(4));
  const toc = pages.map((p, i) => `<a href="${i}.html">${p}</a><br>`).join('');
  for (let i = 0; i < pages.length; i++) {
    const body = Array.from({ length: 24 }, (_, k) => `<h3>${pages[i]} · ${k + 1}</h3><p>这一节讲述 ${pages[i]} 的第 ${k + 1} 个要点：${'内容说明文字。'.repeat(6 + (k % 5))}</p><pre><code>$ tapepack demo --step ${k}</code></pre>`).join('\n');
    wt('docs', `${i}.html`, `<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>${pages[i]} · TapePack 文档</title>
<link rel="stylesheet" href="assets/doc.css"></head><body><nav><b>TapePack 文档</b><br><br>${toc}</nav>
<main><h2>${pages[i]}</h2>${body}<p><a href="${Math.min(i + 1, pages.length - 1)}.html">下一页 →</a></p></main></body></html>`);
  }
  wt('docs', 'index.html', `<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>TapePack 文档</title><link rel="stylesheet" href="assets/doc.css"></head><body><nav><b>TapePack 文档</b><br><br>${toc}</nav><main><h2>欢迎使用</h2><p>从左侧开始阅读。<a href="0.html">快速开始 →</a></p></main></body></html>`);
  // 未引用垃圾大户
  for (const junk of ['README.md', 'CONTRIBUTING.md', 'CHANGELOG.md']) wt('docs', junk, `# ${junk}\n` + '工程文档占位行。\n'.repeat(120));
  wt('docs', 'design/copy.zh.txt', '全部文案母版。'.repeat(300));
  wt('docs', 'design/copy.en.txt', 'EN copy master. '.repeat(300));
  wt('docs', 'design/logo-old.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
  wt('docs', 'img/orphan-1.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
  wt('docs', 'img/orphan-2.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
}

// 汇总
const summary = {};
for (const d of fs.readdirSync(SITES)) {
  let files = 0, bytes = 0;
  const walk = (p) => {
    for (const n of fs.readdirSync(path.join(SITES, d, p))) {
      const r = p ? `${p}/${n}` : n;
      const st = fs.statSync(path.join(SITES, d, r));
      if (st.isDirectory()) walk(r); else { files++; bytes += st.size; }
    }
  };
  walk('');
  summary[d] = { files, bytes };
}
console.log(JSON.stringify(summary, null, 2));

// ---------- 7) vite-react 真实框架应用（入库的 Vite 构建产物，见 test/fixture-vite-react-src）----------
fs.cpSync(path.join(ROOT, 'test/fixture-vite-react'), path.join(SITES, 'vite-react'), { recursive: true });
fs.cpSync(path.join(ROOT, 'test/fixture-vite-vue'), path.join(SITES, 'vite-vue'), { recursive: true });
