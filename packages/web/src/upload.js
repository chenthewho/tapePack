// 「上传到链上」面板：流程与 TapeCode 一致 —— 选链 → 连接钱包 → 选择容器 → 选择项目 → 上传。
// 上传用操作员模式（packages/core/src/onchain.mjs）：主钱包签「充值」「授权」两笔，其余由临时钱包完成，结束退回余额。

import {
  chainContext, listContainers, resolveContainer, planUpload, uploadWithOperator,
  refundOperator, operatorStatus, revokeOperator, operatorOf, fetchBase,
} from '@tapepack/core/src/onchain.mjs';
import { assembleIncremental } from './pipeline.js';
import { getAddress } from 'ethers';
import { watchInjected, connectInjected, connectWalletConnect, restoreWalletConnect, wcProjectId, setWcProjectId } from './wallet.js';

const $ = (id) => document.getElementById(id);
const short = (a) => a.slice(0, 8) + '…' + a.slice(-4);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function fmtNative(wei) {
  const v = Number(wei) / 1e18;
  if (!v) return '0';
  return v < 0.001 ? String(Number(v.toPrecision(2))) : String(Number(v.toFixed(5)));
}
const fmtDate = (ts) => { const d = new Date(ts * 1000); return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`; };

// 读链节点：开发调试时可用 ?rpc= 指向本地分叉节点（仅 localhost 页面生效，线上忽略）
const rpcOverride = (() => {
  const q = new URLSearchParams(location.search).get('rpc');
  return q && /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? [q] : null;
})();

// 临时钥匙：按链存 localStorage（关页面也能找回余额），退款后删除
const keys = {
  load: (cid) => { try { return localStorage.getItem('tapepack:op:' + cid); } catch { return mem.get(cid) || null; } },
  save: (cid, pk) => { try { localStorage.setItem('tapepack:op:' + cid, pk); } catch { mem.set(cid, pk); } },
  clear: (cid) => { try { localStorage.removeItem('tapepack:op:' + cid); } catch { mem.delete(cid); } },
};
const mem = new Map();
const cpuCache = {
  get: (k) => { try { return JSON.parse(localStorage.getItem('tapepack:' + k) || 'null'); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem('tapepack:' + k, JSON.stringify(v)); } catch {} },
};

// scanSeq / planSeq：切链、换账户、断开时递增，晚到的旧结果直接丢弃
const S = { chain: 'xlayer', ctx: null, conn: null, boxes: [], box: null, project: null, plan: null, scanSeq: 0, planSeq: 0, abort: null, busy: false };
const hooked = new WeakSet(); // 已挂过事件监听的 provider（重连不重复挂）
const resetBoxes = () => {
  S.scanSeq++; S.planSeq++; S.boxes = []; S.box = null; S.plan = null;
  $('boxScan').textContent = ''; $('upDone').hidden = true; $('upRevoke').hidden = true;
};

export function mountUpload() {
  S.ctx = chainContext(S.chain, { rpcUrls: rpcOverride || undefined });
  for (const b of document.querySelectorAll('#upChain button')) b.onclick = () => setChain(b.dataset.k);
  watchInjected(renderWalletList);
  $('wcBtn').onclick = startWalletConnect;
  $('wcSave').onclick = () => { setWcProjectId($('wcPid').value); $('wcNeed').hidden = true; startWalletConnect(); };
  $('wDisconnect').onclick = disconnect;
  $('boxSel').onchange = () => selectBox($('boxSel').value);
  $('boxAdd').onclick = addBoxByName;
  $('boxRescan').onclick = () => scanBoxes(true);
  $('rmLeft').onchange = () => refreshPlan();
  $('upGo').onclick = startUpload;
  $('upCancel').onclick = () => { S.abort?.abort(); $('upCancel').disabled = true; $('upText').textContent = '正在停止：当前这笔确认后停止并退回余额…'; };
  $('upRecoverBtn').onclick = recover;
  $('upRevoke').onclick = revoke;
  restoreWalletConnect().then((c) => { if (c && !S.conn) onConnected(c); });
  render();
}

/** 压缩完成后由 main.js 调用：设置当前项目（上链文件清单） */
export function setProject(project) {
  S.project = project;
  $('up').hidden = false;
  refreshPlan();
  render();
}

function setChain(k) {
  if (S.busy || k === S.chain) return;
  S.chain = k;
  S.ctx = chainContext(k, { rpcUrls: rpcOverride || undefined });
  resetBoxes();
  $('upDone').hidden = true;
  render();
  if (S.conn) { scanBoxes(); checkRecover(); }
}

// —— 钱包 ——
function renderWalletList(list) {
  const box = $('wList'); box.textContent = '';
  for (const w of list) {
    const b = document.createElement('button');
    b.innerHTML = (w.icon ? `<img src="${esc(w.icon)}" alt="" style="width:16px;height:16px;vertical-align:-3px;margin-right:6px">` : '') + esc(w.name);
    b.onclick = async () => {
      try { onConnected(await connectInjected(w)); } catch (e) { flash('连接失败：' + (e.message || e)); }
    };
    box.append(b);
  }
  $('wNone').hidden = list.length > 0;
}

async function startWalletConnect() {
  if (!wcProjectId()) { $('wcNeed').hidden = false; return; }
  $('wcBox').hidden = false; $('wcHint').textContent = '正在打开连接窗口…在窗口里选择钱包，或用手机钱包（币安钱包、OKX 等）扫码。';
  $('wcBtn').disabled = true;
  try {
    const conn = await connectWalletConnect();
    $('wcBox').hidden = true;
    onConnected(conn);
  } catch (e) { $('wcHint').textContent = (e.message === '已取消连接' ? '' : '连接失败：') + (e.message || e); }
  finally { $('wcBtn').disabled = false; }
}

function onConnected(conn) {
  S.conn = { ...conn, account: getAddress(conn.account) };
  if (!hooked.has(conn.provider)) {
    hooked.add(conn.provider);
    conn.provider.on?.('accountsChanged', (a) => {
      if (S.conn?.provider !== conn.provider || S.busy) return;
      if (!a?.length) { disconnect(); return; }
      S.conn.account = getAddress(a[0]); resetBoxes(); render(); scanBoxes(); checkRecover();
    });
    conn.provider.on?.('disconnect', () => { if (S.conn?.provider === conn.provider && !S.busy) { S.conn = null; resetBoxes(); render(); } });
  }
  render();
  scanBoxes();
  checkRecover();
}

async function disconnect() {
  if (S.busy) return;
  const c = S.conn; S.conn = null; resetBoxes();
  render();
  await c?.disconnect?.();
}

// —— 容器 ——
async function scanBoxes(force) {
  if (!S.conn) return;
  const seq = ++S.scanSeq, ctx = S.ctx;
  // 先显示上次扫描结果（节点慢时也能立刻选）；10 分钟内扫过就不再自动重扫（点「刷新」强制重扫）
  const boxKey = `boxes-${S.ctx.chainId}-${S.conn.account}`;
  const hit = force ? null : cpuCache.get(boxKey);
  const cached = Array.isArray(hit?.list) ? hit.list : null;
  if (cached?.length && !S.boxes.length) {
    S.boxes = cached;
    selectBox(S.box?.container || cached.find((b) => b.opened)?.container || cached[0].container);
  }
  if (cached && Date.now() - hit.at < 10 * 60_000) { $('boxScan').textContent = ''; render(); return; }
  $('boxScan').textContent = (cached?.length ? '正在刷新' : '正在扫描') + '你在 ' + S.ctx.name + ' 上持有的电路…';
  $('boxSel').disabled = !cached?.length;
  try {
    const list = await listContainers(ctx, S.conn.account, {
      cache: force ? null : cpuCache,
      onProgress: (p) => {
        if (seq !== S.scanSeq) return;
        if (S.boxes.length) return; // 已有缓存列表时不打扰
        $('boxScan').textContent = p.phase === 'tokens' ? `核对持有的电路编号…（处理器 ${p.cpuIndex}，${p.scanned}/${p.max}）` : '正在扫描处理器…';
      },
    });
    if (seq !== S.scanSeq || ctx !== S.ctx) return;
    // 手动添加过的容器保留在列表里
    const manual = S.boxes.filter((b) => b.manual && !list.some((x) => x.container === b.container));
    S.boxes = [...list, ...manual];
    cpuCache.set(boxKey, { at: Date.now(), list });
    $('boxScan').textContent = '';
    selectBox(S.box && S.boxes.some((b) => b.container === S.box.container) ? S.box.container : (S.boxes.find((b) => b.opened)?.container || S.boxes[0]?.container || ''));
  } catch (e) {
    if (seq === S.scanSeq) { $('boxScan').textContent = '扫描失败：' + (e.message || e) + '（可在下方输入站点名）'; return; }
  } finally { $('boxSel').disabled = false; render(); }
}

async function addBoxByName() {
  const v = $('boxInput').value.trim();
  if (!v || !S.conn) return;
  try {
    const b = await resolveContainer(S.ctx, v);
    if (!b.holder || b.holder !== S.conn.account) throw new Error(`${b.name} 的持有人不是当前钱包（${b.holder ? short(b.holder) : '不存在'}）`);
    if (!S.boxes.some((x) => x.container === b.container)) S.boxes.push({ ...b, manual: true });
    selectBox(b.container);
    $('boxInput').value = '';
  } catch (e) { flash(e.message || String(e)); }
}

function selectBox(container) {
  S.box = S.boxes.find((b) => b.container === container) || null;
  S.plan = null;
  $('upDone').hidden = true;
  render();
  refreshPlan();
}

function boxStatusText(b) {
  if (!b) return S.conn ? '没有找到你在 ' + S.ctx.name + ' 上持有的电路容器。' : '';
  if (!b.opened) return '未开通：该电路容器尚未支付开通费，无法写入网站文件。';
  if (b.live) return `已公开，有效期至 ${fmtDate(b.paidUntil)}`;
  return '已开通，未公开（可以上传，但访客暂时打不开，需要先续费公开）';
}

// —— 项目与计划 ——
async function refreshPlan() {
  S.plan = null;
  render();
  if (!S.project || !S.box?.opened || !S.conn) return;
  const seq = ++S.planSeq, ctx = S.ctx, container = S.box.container;
  try {
    // 增量：容器里已有 TapePack 档案时，只把变化的文件打成增量卷（旧卷原样保留）
    let outputs = S.project.outputs, inc = null;
    if (S.project.prepared && !S.project.prepared.single) {
      $('projInfo').textContent = '正在读取链上现有档案…';
      // 只下载文本卷；存储卷（图片 / wasm 等）按文本层里的索引判断变化，不下载
      const base = await fetchBase(ctx, container, {
        onProgress: (p) => { if (seq === S.planSeq) $('projInfo').textContent = `正在读取链上现有档案：${p.path}…`; },
      }).catch(() => null);
      if (seq !== S.planSeq || ctx !== S.ctx) return;
      if (base) {
        inc = await assembleIncremental(S.project.prepared, base);
        if (inc.outputs) outputs = inc.outputs;
      }
    }
    $('projInfo').textContent = '正在与链上比对…';
    const plan = await planUpload(ctx, container, outputs, { removeLeftovers: $('rmLeft').checked });
    if (seq !== S.planSeq || ctx !== S.ctx) return;
    plan.inc = inc;
    S.plan = plan;
  } catch (e) {
    if (seq === S.planSeq) $('projInfo').textContent = '比对失败：' + (e.message || e);
  }
  render();
}

function planText(p) {
  if (!p.calls.length) return `${S.project.outputs.length} 个文件均与链上一致，无需上传`;
  const parts = [`${p.todo.length} 个文件`];
  if (p.leftovers.length && $('rmLeft').checked) parts.push(`删除 ${p.leftovers.length} 个`);
  parts.push(`约 ${fmtNative(p.costWei)} ${S.ctx.currency}`);
  let s = parts.join(' · ');
  if (p.skipped.length) s += `（${p.skipped.length} 个未变化，跳过）`;
  // 增量说明：只有变化的站点文件进增量卷；压实时说明原因
  if (p.inc?.mode === 'delta') s += `。增量更新：站点里 ${p.inc.stats.changed.length} 个文件有变化${p.inc.stats.removed.length ? `、删除 ${p.inc.stats.removed.length} 个` : ''}，打成增量卷 d${p.inc.stats.delta}`;
  else if (p.inc?.mode === 'full' && /压实/.test(p.inc.reason || '')) s += `。${p.inc.reason}`;
  return s;
}

// —— 上传 ——
async function startUpload() {
  if (!S.plan?.calls.length || S.busy) return;
  S.busy = true; S.abort = new AbortController();
  $('upGo').hidden = true; $('upRun').hidden = false; $('upDone').hidden = true; $('upCancel').disabled = false;
  const total = S.plan.calls.length;
  const setText = (t, pct) => { $('upText').textContent = t; if (pct != null) $('upBar').style.width = pct + '%'; };
  setText('准备中…', 0);
  render();
  try {
    const res = await uploadWithOperator({
      ctx: S.ctx, wallet: S.conn.provider, holder: S.conn.account, plan: S.plan, keys, signal: S.abort.signal,
      onEvent: (e) => {
        if (e.t === 'operator:fund') setText(`请在钱包中确认：给临时钱包${e.topUp ? '补充' : '充值'} ${fmtNative(e.amount)} ${S.ctx.currency}（用不完的会退回）`);
        else if (e.t === 'operator:authorise') setText('请在钱包中确认：授权临时钱包写入本容器 24 小时');
        else if (e.t === 'tx') setText(`上传中 ${countFiles(e)} / ${S.plan.todo.length || 1}`, Math.round((e.i - 1) / total * 100));
        else if (e.t === 'file') setText(`上传中 ${e.done} / ${e.total}`, Math.round(e.done / Math.max(1, e.total) * 100));
        else if (e.t === 'refund') setText(`退回剩余 ${fmtNative(e.amount)} ${S.ctx.currency} 到你的钱包…`);
      },
    });
    showDone(res);
  } catch (e) {
    $('upDone').hidden = false;
    $('upDone').innerHTML = `<span class="bad">上传中断：${esc(e.shortMessage || e.message || e)}</span><div class="note">已写入的文件保留在链上；临时钱包的余额已尝试退回（如未退回，页面顶部会提示找回）。再次点「上传」会只传剩下的文件。</div>`;
  } finally {
    S.busy = false; S.abort = null;
    $('upRun').hidden = true; $('upGo').hidden = false;
    checkRecover();
    refreshPlan();
  }
}
function countFiles(e) {
  // 进行中的文件序号：已完成文件数 + 1
  const done = new Set(S.plan.calls.slice(0, e.i - 1).filter((c, k, arr) => !(arr[k + 1] && arr[k + 1].op === 'appendChunk' && arr[k + 1].path === c.path)).map((c) => c.path)).size;
  return Math.min(done + 1, S.plan.todo.length || 1);
}

function showDone(res) {
  const url = `tape://${S.box.name}/`;
  const ok = res.verified.every((v) => v.ok);
  $('upDone').hidden = false;
  $('upDone').innerHTML =
    `<div class="${ok ? 'good' : 'bad'}"><b>${res.uploaded.length ? (ok ? '上传完成' : '上传完成，但复核有不一致') : '已停止'}</b>：<span class="mono">${esc(url)}</span></div>` +
    `<div class="note">写入 ${res.uploaded.length} 个文件 · 共 ${res.txs.length} 笔交易 · 实际花费 ${fmtNative(res.spent)} ${S.ctx.currency}` +
    (res.refunded ? `（充值 ${fmtNative(res.funded)}，已退回 ${fmtNative(res.refunded)}）` : '') + '</div>' +
    (res.verified.length ? `<div class="note">读链复核：${res.verified.map((v) => `${esc(v.path)} ${v.ok ? '✓' : '✗'}`).join('　')}</div>` : '') +
    `<div class="note">临时钱包 ${short(res.operator)} 的钥匙已删除，它对本容器的写入授权会在 24 小时内自动失效；想立即收回可点下方「撤销授权」。</div>`;
  $('upRevoke').hidden = false;
}

async function revoke() {
  if (!S.box || !S.conn || S.busy) return;
  $('upRevoke').disabled = true;
  try {
    const { operator, until } = await operatorOf(S.ctx, S.box.container);
    if (/^0x0{40}$/i.test(operator) || until * 1000 < Date.now()) { flash('当前没有有效的操作员授权'); return; }
    await revokeOperator({ ctx: S.ctx, wallet: S.conn.provider, holder: S.conn.account, container: S.box.container });
    flash('已撤销操作员授权');
    $('upRevoke').hidden = true;
  } catch (e) { flash('撤销失败：' + (e.message || e)); }
  finally { $('upRevoke').disabled = false; }
}

// —— 找回上次中断留在临时钱包里的余额 ——
async function checkRecover() {
  $('upRecover').hidden = true;
  try {
    const st = await operatorStatus(S.ctx, keys);
    if (!st || S.busy) return;
    if (st.balance === 0n) { keys.clear(S.ctx.chainId); return; }
    $('upRecoverText').textContent = `上次上传有 ${fmtNative(st.balance)} ${S.ctx.currency} 留在临时钱包 ${short(st.address)}。`;
    $('upRecover').hidden = false;
    $('upRecoverBtn').disabled = !S.conn;
  } catch {}
}
async function recover() {
  if (!S.conn) return;
  $('upRecoverBtn').disabled = true;
  try {
    const r = await refundOperator({ ctx: S.ctx, keys, to: S.conn.account });
    flash(r.refunded ? `已退回 ${fmtNative(r.refunded)} ${S.ctx.currency}` : '余额不足以支付转账手续费，已清理');
  } catch (e) { flash('退回失败：' + (e.message || e)); }
  checkRecover();
}

function flash(msg) { $('upMsg').textContent = msg; $('upMsg').hidden = false; clearTimeout(flash.t); flash.t = setTimeout(() => { $('upMsg').hidden = true; }, 6000); }

// —— 渲染 ——
function render() {
  for (const b of document.querySelectorAll('#upChain button')) { b.classList.toggle('on', b.dataset.k === S.chain); b.disabled = S.busy; }
  const c = S.conn;
  $('wOff').hidden = !!c; $('wOn').hidden = !c;
  if (c) { $('wAddr').textContent = short(c.account); $('wName').textContent = c.name; }
  $('wDisconnect').disabled = S.busy;
  $('stWallet').classList.toggle('done', !!c);

  const sel = $('boxSel');
  sel.innerHTML = S.boxes.length
    ? S.boxes.map((b) => `<option value="${b.container}"${S.box?.container === b.container ? ' selected' : ''}>${esc(b.name)}${b.opened ? '' : '（未开通）'}</option>`).join('')
    : '<option value="">' + (c ? '—' : '请先连接钱包') + '</option>';
  sel.disabled = !c || S.busy;
  // 选中容器的状态；没有容器时，扫描结束才提示「没找到」
  $('boxStatus').textContent = S.box ? boxStatusText(S.box) : (c && !$('boxScan').textContent ? boxStatusText(null) : '');
  if (!c) $('boxScan').textContent = '';
  $('boxManual').hidden = !c;
  $('stBox').classList.toggle('done', !!S.box?.opened);

  $('projName').textContent = S.project ? S.project.name : '先压缩一个站点';
  if (S.plan) $('projInfo').textContent = planText(S.plan);
  else if (!S.box?.opened || !c) $('projInfo').textContent = S.project ? `${S.project.outputs.length} 个上链文件` : '';
  $('rmLeftWrap').hidden = !(S.plan?.leftovers.length);
  $('rmLeftN').textContent = S.plan?.leftovers.length ? `（${S.plan.leftovers.join('、')}）` : '';
  $('stProj').classList.toggle('done', !!S.plan);

  $('upGo').disabled = !(S.plan?.calls.length) || S.busy;
  $('upGo').textContent = S.plan && !S.plan.calls.length ? '链上已是最新' : '上传';
}
