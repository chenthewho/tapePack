import { readZip, packWeb, outputsToZip } from './pipeline.js';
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

async function takeZip(file) {
  try {
    const files = readZip(await file.arrayBuffer());
    if (!files.length) throw new Error('zip 里没有可用文件');
    current = { files };
    $('picked').innerHTML = `<b>${file.name}</b> · ${files.length} 文件 · ${fmt(files.reduce((s, f) => s + f.bytes.length, 0))}`;
    const ul = $('files').querySelector('ul'); ul.textContent = '';
    $('files').hidden = false;
    for (const f of files.slice(0, 200)) { const li = document.createElement('li'); li.textContent = `${f.path} (${f.bytes.length}B)`; ul.append(li); }
    $('run').disabled = false;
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
    $('stages').textContent = report.stages.map((s) => `${s.stage}: -${fmt(s.saved || 0)}`).join(' · ') || '（已是很小的站点）';
    const tb = $('chains').querySelector('tbody'); tb.textContent = '';
    for (const c of chainRows) {
      const tr = document.createElement('tr');
      tr.innerHTML = c.error
        ? `<td>${c.chain}</td><td colspan="4" class="dim">${c.error}</td>`
        : `<td>${c.chain}</td><td class="mono">${c.gasPriceGwei} gwei</td><td class="mono">${(c.execNative * 1e6).toPrecision(3)}e-6 ${c.currency}</td><td class="mono">${c.l1FeeMode === 'oracle' ? (c.l1DataNative * 1e6).toPrecision(3) + 'e-6' : '—'}</td><td class="mono">$${c.totalUsd}</td>`;
      tb.append(tr);
    }
    current.zip = outputsToZip(outputs, report);
    $('result').hidden = false;
    p.textContent = '完成。';
    window.__tapepackE2E = { ok: true, report };
  } catch (e) {
    p.textContent = '失败：' + (e && e.message || e);
    window.__tapepackE2E = { ok: false, error: String(e && e.message || e) };
  } finally { $('run').disabled = false; }
};

$('dlZip').onclick = () => download('tapepack-out.zip', current.zip);
$('dlIndex').onclick = () => { const f = current.outputs.find((o) => o.path === 'index.html'); if (f) download('index.html', f.bytes); };
function download(name, u8) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([u8], { type: 'application/octet-stream' }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// —— E2E 自测模式：?e2e=1 自动拉取内置 fixture 跑全流程（无文件选择器环境下用）——
if (new URLSearchParams(location.search).get('e2e')) {
  const paths = ['index.html', 'page2.html', 'css/site.css', 'css/base.css', 'js/app.js', 'js/lib/util.js', 'js/lib/lazy.js', 'js/big-data.js', 'data.json', 'img/logo.svg', 'img/pixel.png', 'img/blob.bin'];
  try {
    const files = [];
    for (const p of paths) {
      const r = await fetch('/fixture-site/' + p);
      if (!r.ok) throw new Error('fixture 缺 ' + p);
      files.push({ path: p, bytes: new Uint8Array(await r.arrayBuffer()) });
    }
    current = { files };
    $('run').disabled = false;
    $('run').click();
  } catch (e) { window.__tapepackE2E = { ok: false, error: String(e.message || e) }; }
}
