import { readZip, packWeb, outputsToZip } from './pipeline.js';
import { mountUpload, setProject } from './upload.js';
import { compareChains } from '@tapepack/core/src/estimate.mjs';

const $ = (id) => document.getElementById(id);
let current = null; // { files, outputs, report, zip }

const drop = $('drop'), zipInput = $('zipInput');
drop.onclick = () => zipInput.click();
drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('hover'); };
drop.ondragleave = () => drop.classList.remove('hover');
drop.ondrop = async (e) => {
  e.preventDefault(); drop.classList.remove('hover');
  const f = e.dataTransfer.files[0];
  if (f) takeZip(f);
};
zipInput.onchange = () => { if (zipInput.files[0]) takeZip(zipInput.files[0]); };

function fmt(b) { return b >= 1048576 ? (b / 1048576).toFixed(2) + ' MB' : (b / 1024).toFixed(1) + ' KB'; }

function showPicked(label, files) {
  $('demoBanner').hidden = label !== 'demo';
  $('picked').innerHTML = `<b>${label === 'demo' ? '内置示例站点' : label}</b> · ${files.length} 文件 · ${fmt(files.reduce((s, f) => s + f.bytes.length, 0))}`;
  renderFileList(files);
  $('files').hidden = false;
  $('run').disabled = false;
}

const CATS = [
  ['媒体', /\.(mp4|webm|mov|mp3|wav|ogg)$/i],
  ['图片', /\.(png|jpe?g|webp|avif|gif|svg|ico)$/i],
  ['字体', /\.(woff2?|ttf|otf|eot)$/i],
  ['WASM/二进制', /\.(wasm|bin|tpk|pen|glsl)$/i],
  ['脚本', /\.(m?js|cjs)$/i],
  ['样式', /\.css$/i],
  ['页面', /\.html?$/i],
  ['数据/文档', /\.(json|xml|csv|txt|md|map|webmanifest)$/i],
];
function categorize(path) {
  for (const [name, re] of CATS) if (re.test(path)) return name;
  return '其他';
}
const MAX_PER_CAT = 60;

/** 文件清单：按类型分组（组间按总大小降序），组内按文件大小降序；pruned 单独一组划线展示 */
function renderFileList(files, prunedPaths = new Set()) {
  const box = $('fileGroups'); box.textContent = '';
  const groups = new Map();
  for (const f of files) {
    const c = categorize(f.path);
    if (!groups.has(c)) groups.set(c, []);
    groups.get(c).push(f);
  }
  const sorted = [...groups.entries()]
    .map(([c, list]) => [c, list.sort((a, b) => b.bytes.length - a.bytes.length), list.reduce((s, f) => s + f.bytes.length, 0)])
    .sort((a, b) => b[2] - a[2]);
  for (const [cat, list, total] of sorted) {
    const h = document.createElement('div');
    h.className = 'cat';
    h.innerHTML = `${cat}<span class="sub">${list.length} 文件 · ${fmt(total)}</span>`;
    box.append(h);
    const ul = document.createElement('ul');
    for (const f of list.slice(0, MAX_PER_CAT)) {
      const li = document.createElement('li');
      if (prunedPaths.has(f.path)) li.className = 'dropped';
      const name = document.createElement('span'); name.textContent = f.path;
      const sz = document.createElement('span'); sz.className = 'sz'; sz.textContent = fmt(f.bytes.length);
      li.append(name, sz);
      ul.append(li);
    }
    if (list.length > MAX_PER_CAT) {
      const li = document.createElement('li');
      li.textContent = `…还有 ${list.length - MAX_PER_CAT} 个更小的文件`;
      ul.append(li);
    }
    box.append(ul);
  }
}

async function takeZip(file) {
  try {
    const files = readZip(await file.arrayBuffer());
    if (!files.length) throw new Error('zip 里没有可用文件');
    current = { files, name: file.name.replace(/\.zip$/i, '') };
    showPicked(file.name, files);
  } catch (e) { alert('读取失败：' + e.message); }
}

$('run').onclick = async () => {
  if (!current?.files) return;
  $('run').disabled = true;
  const p = $('progress');
  try {
    p.textContent = '初始化 esbuild-wasm…';
    const { outputs, report } = await packWeb(current.files, {
      preset: $('preset').value,
      single: $('single').checked,
      prune: $('prune').checked,
    });
    current.outputs = outputs; current.report = report;
    // 压缩结果先落定（链上费用查询失败不影响主结果）
    current.outputs = outputs; current.report = report;
    window.__tapepackE2E = { ok: true, report };

    p.textContent = '查询三链费用…';
    let chainRows = [];
    try {
      // web 端不引入部署编码器（node:crypto）；L1 数据费按 skipped 显示，精确值走 CLI/MCP
      chainRows = await Promise.race([
        compareChains(outputs),
        new Promise((res) => setTimeout(() => res([{ chain: 'all', error: '查询超时（网络受限）' }]), 15000)),
      ]);
    } catch (e) { chainRows = [{ chain: 'all', error: String(e.message || e).slice(0, 100) }]; }

    $('rBefore').textContent = fmt(report.input.bytes);
    $('rAfter').textContent = fmt(report.output.bytes);
    $('rSaved').textContent = report.output.savedPct + '%';
    $('rGas').textContent = report.gasEstimate.savedPct + '%';
    $('bar').style.width = (100 - report.output.ratio * 100).toFixed(1) + '%';
    $('stages').textContent = [
      report.pruned?.count ? `剪枝: -${report.pruned.count} 文件/-${fmt(report.pruned.bytes)}` : null,
      ...report.stages.map((s) => `${s.stage}: -${fmt(s.saved || 0)}`),
    ].filter(Boolean).join(' · ') || '（已是很小的站点）';
    const tb = $('chains').querySelector('tbody'); tb.textContent = '';
    for (const c of chainRows) {
      const tr = document.createElement('tr');
      tr.innerHTML = c.error
        ? `<td>${c.chain}</td><td colspan="4" class="dim">${c.error}</td>`
        : `<td>${c.chain}</td><td class="mono">${c.gasPriceGwei} gwei</td><td class="mono">${(c.execNative * 1e6).toPrecision(3)}e-6 ${c.currency}</td><td class="mono">${c.l1FeeMode === 'oracle' ? (c.l1DataNative * 1e6).toPrecision(3) + 'e-6' : '—'}</td><td class="mono">$${c.totalUsd}</td>`;
      tb.append(tr);
    }
    current.zip = outputsToZip(outputs, report);
    // 上链文件 = 交付物（single 模式只有入口 html，档案已内嵌）
    setProject({ name: current.name || 'site', outputs: report.single ? outputs.filter((o) => o.group === 'loader') : outputs });
    $('result').hidden = false;
    renderArtifacts(outputs);
    p.textContent = '完成。';
    // 文件清单更新：被剪枝的文件划线显示
    if (report.pruned?.count) renderFileList(current.files, new Set(report.pruned.files));
    window.__tapepackE2E = { ok: true, report };
  } catch (e) {
    p.textContent = '失败：' + (e && e.message || e);
    window.__tapepackE2E = { ok: false, error: String(e && e.message || e) };
  } finally { $('run').disabled = false; }
};

// zip 名即 TapeCode 导入后的项目名
const zipName = () => (current.name || 'site').replace(/[\\/:*?"<>|]/g, '_') + '-tapepack.zip';
$('dlZip').onclick = () => download(zipName(), current.zip);
// TapeCode 目前没有跨站导入入口（只有「导入 zip 或文件…」），这里先下载再打开它，用户手动选 zip
$('toTapeCode').onclick = () => {
  download(zipName(), current.zip);
  window.open('https://tapecode.ai/', '_blank', 'noopener');
  $('tcZip').textContent = zipName();
  $('tcHint').hidden = false;
};

const GROUP_DESC = {
  loader: '自解压入口（上链为 index.html，原生 API 解压，无需外壳支持）',
  text: '文本档案：HTML/JS/CSS 等合并后单流 gzip（浏览器原生解压）',
  stored: '存储档案：图片/字体/wasm 等已压缩资产，原样保存',
};
function loaderDesc(p, multi) {
  if (p === 'tpk-loader.js') return '共享引导脚本（多页站点各入口共用，原生 API 解压）';
  if (!multi) return GROUP_DESC.loader;
  return '页面入口（几百字节，使 ' + p + ' 可直接访问；内容在档案里）';
}
function renderArtifacts(outputs) {
  const tb = $('artifacts').querySelector('tbody'); tb.textContent = '';
  for (const o of outputs) {
    const tr = document.createElement('tr');
    const name = document.createElement('td'); name.className = 'mono'; name.textContent = o.path;
    const desc = document.createElement('td'); desc.className = 'note'; desc.textContent = o.group === 'loader' ? loaderDesc(o.path, outputs.some((x) => x.path === 'tpk-loader.js')) : GROUP_DESC[o.group] || o.group;
    const size = document.createElement('td'); size.className = 'mono'; size.style.textAlign = 'right'; size.textContent = fmt(o.bytes.length);
    const act = document.createElement('td');
    const btn = document.createElement('button'); btn.style.fontSize = '13px'; btn.style.padding = '4px 12px'; btn.textContent = '下载';
    btn.onclick = () => download(o.path, o.bytes);
    act.append(btn);
    tr.append(name, desc, size, act);
    tb.append(tr);
  }
}
function download(name, u8) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([u8], { type: 'application/octet-stream' }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// —— 示例站点：显式按钮加载；?e2e=1 是同一入口的自动化别名（也会显示示例横幅）——
async function loadDemo() {
  const paths = ['index.html', 'page2.html', 'css/site.css', 'css/base.css', 'js/app.js', 'js/lib/util.js', 'js/lib/lazy.js', 'js/big-data.js', 'data.json', 'img/logo.svg', 'img/pixel.png', 'img/blob.bin'];
  const files = [];
  for (const p of paths) {
    const r = await fetch((import.meta.env.BASE_URL || '/') + 'fixture-site/' + p);
    if (!r.ok) throw new Error('示例文件缺 ' + p);
    files.push({ path: p, bytes: new Uint8Array(await r.arrayBuffer()) });
  }
  current = { files, name: "tapepack-demo" };
  showPicked('demo', files);
}
$('loadDemo').onclick = () => loadDemo().catch((e) => alert('示例加载失败：' + e.message));

if (new URLSearchParams(location.search).get('e2e')) {
  try { await loadDemo(); $('run').click(); }
  catch (e) { window.__tapepackE2E = { ok: false, error: String(e.message || e) }; }
}

mountUpload();
