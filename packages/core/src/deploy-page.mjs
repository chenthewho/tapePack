// 生成自包含的部署页（deploy.html）：所有 calldata 在生成时预编码并内嵌，
// 页面只做「连钱包 → 切链 → 逐笔 eth_sendTransaction」。不接触私钥，签名全在用户钱包里。
//
//   tapepack deploy-page <outDir> --container 0x... --chain xlayer [--site 1.2.344]
//
// 特性：
//   - 断点续传：每笔调用按 calldata 哈希记进 localStorage，重开页面自动跳过已完成笔
//   - 费用预估：按链当前 gasPrice 实时算总费用显示
//   - 部署完可读链复核（走公共 RPC，X Layer/BNB/Base 均支持浏览器跨域）

import fs from 'node:fs';
import path from 'node:path';
import { buildDeployPlan } from './deploy-plan.mjs';
import { chainByKey } from './chains.mjs';

export function generateDeployPage(outDir, { container, chainKey = 'xlayer', siteName = '', fallback = '/index.html' } = {}) {
  const chain = chainByKey(chainKey);
  if (!chain) throw new Error('unknown chain: ' + chainKey);

  const outputs = fs.readdirSync(outDir)
    .filter((n) => !n.startsWith('tpack-') && n !== 'deploy.html')
    .map((n) => ({ path: n, bytes: new Uint8Array(fs.readFileSync(path.join(outDir, n))) }));
  if (!outputs.length) throw new Error(`no outputs in ${outDir}`);

  const plan = buildDeployPlan(outputs, container, { fallback });

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const calls = plan.calls.map((c) => ({
    op: c.op, path: c.path, data: c.data,
    sha256: c.sha256 || null, expectIndex: c.expectIndex ?? null,
    gasEstimate: c.gasEstimate,
  }));

  const html = `<!doctype html>
<html lang="zh"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>tapePack 部署 · ${esc(siteName || container)}</title>
<style>
body{font:15px/1.7 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;max-width:860px;margin:32px auto;padding:0 16px;color:#111}
.mono{font-family:ui-monospace,Menlo,monospace;font-size:13px;word-break:break-all}
table{border-collapse:collapse;width:100%;margin:12px 0}
td{border-bottom:1px solid #eee;padding:6px 4px;vertical-align:top}
button{font-size:15px;padding:9px 18px;margin:6px 10px 6px 0}
#log{white-space:pre-wrap;background:#f6f6f6;padding:12px;border-radius:8px;min-height:3em;max-height:320px;overflow:auto}
.ok{color:#0a7a2f}.bad{color:#b3261e}.warn{color:#a15c00}.dim{color:#777}
.note{background:#eef4ff;border-left:4px solid #3b6fd6;padding:10px 14px;margin:14px 0}
h2{font-size:17px;margin-top:28px}
.st-done{color:#0a7a2f}.st-skip{color:#777}.st-fail{color:#b3261e}.st-wait{color:#333}
</style></head><body>
<h1>tapePack 上链部署</h1>
<div class="note">本页由 tapePack 生成，<b>不接触私钥</b>：所有交易由你的浏览器钱包签名。每笔完成后进度记入本页 localStorage，中途断开可重开本页续传。</div>

<h2>参数</h2>
<table>
<tr><td>链</td><td class="mono">${esc(chain.name)}（chainId ${chain.chainId}，付 ${chain.currency}）</td></tr>
<tr><td>容器</td><td class="mono">${esc(container)}</td></tr>
${siteName ? `<tr><td>站点名</td><td class="mono">${esc(siteName)}.tape（部署后可访问）</td></tr>` : ''}
<tr><td>交易笔数</td><td class="mono">${calls.length}（putFile / appendChunk / setFallback / removeFile）</td></tr>
<tr><td>当前 gasPrice</td><td class="mono" id="gp">—</td></tr>
<tr><td>预估总费用</td><td class="mono" id="cost">—</td></tr>
</table>

<button id="connect">1. 连接钱包并切到 ${esc(chain.name)}</button>
<button id="run" disabled>2. 全部部署（逐笔签名）</button>
<button id="verify" disabled>3. 读链复核</button>
<div id="log" class="mono"></div>
<h2>交易清单</h2>
<table id="rows"></table>

<script>
const CHAIN = ${JSON.stringify({ chainIdHex: '0x' + chain.chainId.toString(16), name: chain.name, currency: chain.currency, rpc: chain.rpcs[0], explorer: chain.explorer, registry: chain.registry })};
const CONTAINER = ${JSON.stringify(container)};
const CALLS = ${JSON.stringify(calls)};
const DONE_KEY = 'tapepack-deploy:' + CONTAINER.toLowerCase() + ':' + CHAIN.chainIdHex;
const $ = (id) => document.getElementById(id);
const log = (m, c) => { const d = document.createElement('div'); if (c) d.className = c; d.textContent = m; $('log').append(d); $('log').scrollTop = 1e9; };
const done = new Set(JSON.parse(localStorage.getItem(DONE_KEY) || '[]'));

// —— 费用预估（生成时给的 gasEstimate × 当前 gasPrice）——
(async () => {
  try {
    const j = await (await fetch(CHAIN.rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_gasPrice', params: [] }) })).json();
    const gwei = parseInt(j.result, 16) / 1e9;
    const gasSum = CALLS.reduce((s, c) => s + Number(c.gasEstimate), 0);
    $('gp').textContent = gwei + ' gwei';
    $('cost').textContent = (gasSum * gwei / 1e9).toPrecision(3) + ' ' + CHAIN.currency + '（按当前 gasPrice 估）';
  } catch (e) { $('cost').textContent = '取价失败（不影响部署）'; }
})();

// —— 交易清单渲染 ——
const rows = $('rows');
function render() {
  rows.textContent = '';
  CALLS.forEach((c, i) => {
    const tr = document.createElement('tr');
    const st = done.has(i) ? '<span class="st-done">已完成</span>' : '<span class="st-wait">待发</span>';
    tr.innerHTML = '<td class="dim">' + (i + 1) + '</td><td class="mono">' + c.op + (c.expectIndex != null ? ' #' + c.expectIndex : '') + '</td><td class="mono">' + c.path + '</td><td>' + st + '</td>';
    rows.append(tr);
  });
}
render();

const rpc = (m, p) => window.ethereum.request({ method: m, params: p });
let account = null;

$('connect').onclick = async () => {
  if (!window.ethereum) { log('未检测到浏览器钱包。', 'bad'); return; }
  try {
    [account] = await rpc('eth_requestAccounts', []);
    log('已连接 ' + account);
    const id = await rpc('eth_chainId', []);
    if (id !== CHAIN.chainIdHex) {
      try { await rpc('wallet_switchEthereumChain', [{ chainId: CHAIN.chainIdHex }]); }
      catch (e) {
        if (e.code === 4902 || /Unrecognized|not been added/i.test(String(e && e.message))) {
          await rpc('wallet_addEthereumChain', [{ chainId: CHAIN.chainIdHex, chainName: CHAIN.name, nativeCurrency: { name: CHAIN.currency, symbol: CHAIN.currency, decimals: 18 }, rpcUrls: [CHAIN.rpc], blockExplorerUrls: [CHAIN.explorer] }]);
        } else throw e;
      }
    }
    const id2 = await rpc('eth_chainId', []);
    if (id2 !== CHAIN.chainIdHex) { log('钱包不在 ' + CHAIN.name + '，停止。', 'bad'); return; }
    log('已切到 ' + CHAIN.name + '。');
    $('run').disabled = false;
  } catch (e) { log('连接失败：' + (e && e.message || e), 'bad'); }
};

async function waitTx(hash) {
  for (let i = 0; i < 200; i++) {
    const r = await rpc('eth_getTransactionReceipt', [hash]);
    if (r) return r.status === '0x1';
    await new Promise((s) => setTimeout(s, 3000));
  }
  return false;
}

$('run').onclick = async () => {
  if (!account) { log('先连接钱包。', 'bad'); return; }
  $('run').disabled = true;
  try {
    for (let i = 0; i < CALLS.length; i++) {
      if (done.has(i)) continue;
      const c = CALLS[i];
      log('发送 ' + (i + 1) + '/' + CALLS.length + '：' + c.op + ' ' + c.path);
      const gas = await rpc('eth_estimateGas', [{ from: account, to: CONTAINER, data: c.data }]);
      const hash = await rpc('eth_sendTransaction', [{ from: account, to: CONTAINER, data: c.data, chainId: CHAIN.chainIdHex, gas: '0x' + Math.ceil(parseInt(gas, 16) * 1.3).toString(16) }]);
      log('  tx ' + hash, 'dim');
      const ok = await waitTx(hash);
      if (!ok) { log('  失败（回滚）。请检查钱包权限后重试；已完成笔不会重发。', 'bad'); break; }
      done.add(i);
      localStorage.setItem(DONE_KEY, JSON.stringify([...done]));
      render();
    }
    if (done.size === CALLS.length) { log('全部完成。', 'ok'); $('verify').disabled = false; }
    else $('run').disabled = false;
  } catch (e) {
    log('中断：' + (e && e.message || e), 'bad');
    $('run').disabled = false;
  }
};

// —— 读链复核：fileInfo 逐路径查 size/sha（view 调用，走公共 RPC）——
$('verify').onclick = async () => {
  // fileInfo(address,string) 的 ABI 手工编码：selector + 地址 + 偏移 0x40 + 串长 + 串
  const hexOfStr = (s) => [...unescape(encodeURIComponent(s))].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  const w = (n) => BigInt(n).toString(16).padStart(64, '0');
  const paths = [...new Set(CALLS.filter((c) => c.op === 'putFile').map((c) => c.path))];
  let allOk = true;
  for (const p of paths) {
    const h = hexOfStr(p);
    const data = '0x6c609107' + CONTAINER.slice(2).toLowerCase().padStart(64, '0') + w(0x40) + w(h.length / 2) + h.padEnd(Math.ceil(h.length / 64) * 64, '0');
    try {
      // 优先走钱包自带节点（已连接），失败再直连公共 RPC
      let resultHex = null;
      try { resultHex = await rpc('eth_call', [{ to: CHAIN.registry, data }, 'latest']); } catch (e) {}
      if (!resultHex) {
        const j = await (await fetch(CHAIN.rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: CHAIN.registry, data }, 'latest'] }) })).json();
        resultHex = j.result;
      }
      if (!resultHex) throw new Error('empty');
      // 返回 (uint size, string contentType, bytes32 sha, uint updatedAt, uint chunkCount)：sha 是第 3 个字
      const gotSha = '0x' + resultHex.slice(2 + 128, 2 + 192);
      const want = CALLS.find((c) => c.op === 'putFile' && c.path === p && c.sha256)?.sha256;
      const ok = want && gotSha.toLowerCase() === want.toLowerCase();
      log((ok ? '校验通过 ' : '校验不一致 ') + p + ' sha=' + gotSha.slice(0, 18) + '…', ok ? 'ok' : 'bad');
      if (!ok) allOk = false;
    } catch (e) { log('校验请求失败 ' + p, 'bad'); allOk = false; }
  }
  log(allOk ? '读链复核全部通过。站点已上链。' : '复核有异常，可用 tapepack inspect 复查。', allOk ? 'ok' : 'warn');
};
</script>
</body></html>`;

  const out = path.join(outDir, 'deploy.html');
  fs.writeFileSync(out, html);
  return { out, calls: plan.calls.length, totals: plan.totals };
}
