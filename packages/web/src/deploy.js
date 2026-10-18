// 交付 · 直接上链（设计稿 design/Deploy.html）：连接钱包 → 链与容器 → 交易计划 → 上传 → 完成。
// 临时钱包的写入授权 2 小时自动失效（onchain.OPERATOR_TTL），不提供撤销功能。
// 上传用操作员模式（与 TapeCode 一致，packages/core/src/onchain.mjs）：主钱包只确认「充值」「授权」两笔，
// 其余由临时钱包逐笔写入，结束自动退回余额。容器里已有 TapePack 档案时自动增量（只传变化的文件）。
// 状态：组件 state.dp（可渲染的部分）+ 本模块闭包 S（连接、链上下文、计划等不可序列化的部分）。

import { getAddress } from 'ethers';
import {
  chainContext, listContainers, resolveContainer, planUpload, uploadWithOperator,
  refundOperator, operatorStatus, fetchBase, OPERATOR_TTL, OPERATOR_BUSY,
} from '@tapepack/core/src/onchain.mjs';
import { chainByKey } from '@tapepack/core/src/chains.mjs';
import { refreshPrices, priceOf, priceIsLive } from './prices.js';
import { serviceFee, FEE_CAP_USD, FEE_FREE_BELOW_USD, FEE_TO } from '@tapepack/core/src/fee.mjs';
import { keys } from './keystore.js';
import { assembleIncremental } from './pipeline.js';
import { watchInjected, connectInjected, connectWalletConnect, restoreWalletConnect, wcProjectId } from './wallet.js';
import { fmtBytes, fmtUsd } from './workbench.js';
import { track, reasonOf, usdBucket } from './meter.js';

export const DP_CHAINS = ['bnb', 'xlayer', 'base'];
const short = (a) => a.slice(0, 6) + '…' + a.slice(-4);
const fmtGas = (g) => Number(g).toLocaleString('en-US');
export function fmtNative(wei) {
  const v = Number(wei) / 1e18;
  if (!v) return '0';
  return v < 0.001 ? String(Number(v.toPrecision(2))) : String(Number(v.toFixed(5)));
}
const usdOf = (key, wei) => (Number(wei) / 1e18) * priceOf(key); // 实时币价（prices.js）
/** 站点名 → 官方网关地址（1.2.344.tape → https://1-2-344.tapekit.org/） */
export const gatewayUrl = (name) => 'https://' + String(name).replace(/\.tape$/i, '').replace(/\./g, '-') + '.tapekit.org/';

// 读链节点：开发调试时可用 ?rpc=<本地分叉节点>&rpcChain=<链，默认 xlayer> 指向分叉节点。
// 只在开发构建里存在（审计 #6：import.meta.env.DEV 为 false 时整段被剔除，线上产物没有这个入口）；
// 只替换那一条链：其他链仍走公共节点（分叉节点收到别的链的地址会空转）
const rpcOverride = import.meta.env.DEV ? (() => {
  const u = new URLSearchParams(location.search);
  return u.get('rpc') && /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? { chain: u.get('rpcChain') || 'xlayer', urls: [u.get('rpc')] } : null;
})() : null;
const ctxOf = (key) => chainContext(key, { rpcUrls: rpcOverride?.chain === key ? rpcOverride.urls : undefined });

const cache = {
  get: (k) => { try { return JSON.parse(localStorage.getItem('tapepack:' + k) || 'null'); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem('tapepack:' + k, JSON.stringify(v)); } catch {} },
};

export const dpInitial = () => ({
  open: false, step: 0, src: '', chain: 'xlayer', fixed: false, name: '',
  boxes: [], box: '', scanning: false, scanMsg: '', manual: '', manualErr: '', adding: false,
  planBusy: false, planMsg: '', planErr: '', plan: null, rmLeft: false, full: false, // full：整体重新打包（不增量、删旧卷）
  run: null, done: null, recover: null, notice: '',
  left: [], leftMsg: '', // 页面打开时扫到的临时钱包余额（三条链），与自动退回结果
});

/**
 * @param comp 组件（state.dp、state.wal、state.walletList、state.wallet / walletOpen 等由这里维护）
 */
export function dpController(comp) {
  const get = () => comp.state.dp;
  const set = (patch) => comp.setState({ dp: { ...get(), ...patch } });
  const S = { conn: null, ctx: ctxOf('xlayer'), project: null, plan: null, abort: null, busy: false, scanSeq: 0, planSeq: 0, list: [] };
  const hooked = new WeakSet();

  // —— 钱包 ——
  function onConnected(conn) {
    S.conn = { ...conn, account: getAddress(conn.account) };
    if (!hooked.has(conn.provider)) {
      hooked.add(conn.provider);
      conn.provider.on?.('accountsChanged', (a) => {
        if (S.conn?.provider !== conn.provider || S.busy) return;
        if (!a?.length) { disconnect(); return; }
        S.conn.account = getAddress(a[0]);
        comp.setState({ wal: { ...comp.state.wal, account: S.conn.account } });
        resetBoxes(); if (get().open && get().step >= 1) { scan(); checkRecover(); }
      });
      conn.provider.on?.('disconnect', () => { if (S.conn?.provider === conn.provider && !S.busy) { S.conn = null; comp.setState({ wallet: null, wal: null }); resetBoxes(); } });
    }
    comp.setState({ wallet: 'on', wal: { account: S.conn.account, name: conn.name, kind: conn.kind }, walletOpen: false, walletErr: '' });
    // 部署面板停在「连接钱包」时自动进入下一步
    if (get().open && get().step === 0) goStep(1);
    else if (get().open && get().step === 1) { scan(); checkRecover(); }
  }
  async function connect(i) {
    const w = S.list[i];
    if (!w) return;
    comp.setState({ wallet: 'connecting', walletIdx: i, walletErr: '' });
    track('wallet_pick', { kind: 'injected', name: w.name });
    let conn;
    try { conn = await connectInjected(w); }
    catch (e) {
      track('wallet_fail', { kind: 'injected', name: w.name, reason: reasonOf(e) });
      comp.setState({ wallet: null, walletErr: String(e.shortMessage || e.message || e) });
      return;
    }
    track('wallet_ok', { kind: 'injected', name: w.name });
    onConnected(conn);
  }
  async function connectWC() {
    track('wallet_pick', { kind: 'wc' });
    if (!wcProjectId()) { track('wallet_fail', { kind: 'wc', reason: 'no-project-id' }); comp.setState({ walletErr: 'nowc' }); return; }
    comp.setState({ wallet: 'connecting', walletIdx: -2, walletErr: '' });
    let conn;
    try { conn = await connectWalletConnect(); }
    catch (e) {
      const cancelled = e.message === '已取消连接';
      track('wallet_fail', { kind: 'wc', reason: cancelled ? 'cancelled' : reasonOf(e) });
      comp.setState({ wallet: null, walletErr: cancelled ? '' : String(e.message || e) });
      return;
    }
    track('wallet_ok', { kind: 'wc', name: conn.name });
    onConnected(conn);
  }
  async function disconnect() {
    if (S.busy) return;
    const c = S.conn; S.conn = null;
    comp.setState({ wallet: null, wal: null, walletMenu: false });
    resetBoxes();
    if (get().open && get().step > 0 && !get().done) set({ step: 0 });
    await c?.disconnect?.();
  }

  // —— 打开 / 步骤 ——
  function goStep(n) {
    set({ step: n });
    if (n === 1) { scan(); checkRecover(); }
    if (n === 2) makePlan(true);
  }
  /** 打开部署面板。project：{ name, outputs, prepared, report, rawFiles, fixed?: { chainKey, container, name } } */
  function open(project) {
    if (S.busy) { document.getElementById('deploy')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    track('wallet_open', { from: project.fixed ? 'check' : 'pack', connected: S.conn ? 1 : 0 });
    // 已经连着钱包（之前连过 / 恢复了 WalletConnect）时补一条，漏斗按顺序匹配，否则这些会话会停在 wallet_open
    if (S.conn) track('wallet_ok', { kind: S.conn.kind, name: S.conn.name, already: 1 });
    S.project = project; S.plan = null; S.serial = false; S.acc = { funded: 0n, txs: 0 }; // 多轮（自动续传 / 继续上传）累计
    const fixed = project.fixed || null;
    const chain = fixed?.chainKey || get().chain;
    if (chain !== S.ctx.key) S.ctx = ctxOf(chain);
    const sameChain = get().chain === chain;
    set({ ...dpInitial(), left: get().left, leftMsg: get().leftMsg, open: true, chain, fixed: !!fixed, name: project.name, boxes: sameChain ? get().boxes : [], box: fixed?.container || (sameChain ? get().box : ''), step: 0 });
    goStep(S.conn ? 1 : 0);
    setTimeout(() => document.getElementById('deploy')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  }
  function close() { if (!S.busy) set({ open: false }); }
  function setChain(k) {
    if (S.busy || get().fixed || k === get().chain) return;
    S.ctx = ctxOf(k);
    set({ chain: k, box: '', boxes: [], plan: null, recover: null });
    resetBoxes();
    if (get().step >= 1 && S.conn) { scan(); checkRecover(); }
  }
  function resetBoxes() { S.scanSeq++; S.planSeq++; S.plan = null; set({ boxes: get().fixed ? get().boxes : [], plan: null, scanMsg: '' }); }

  // —— 容器 ——
  async function scan(force) {
    if (!S.conn) return;
    const seq = ++S.scanSeq, ctx = S.ctx, fixed = S.project?.fixed;
    if (fixed) {
      // 「测试你的站点」重新上传：容器已确定，只核对持有人（输入的是容器地址时从持有列表里找）
      set({ scanning: true, scanMsg: '' });
      try {
        let b = fixed.byName ? await resolveContainer(ctx, fixed.name) : null;
        if (!b) {
          const list = await listContainers(ctx, S.conn.account, { cache });
          b = list.find((x) => x.container === fixed.container) || null;
          if (b) b.holder = S.conn.account;
        }
        if (seq !== S.scanSeq) return;
        const mine = !!b && !!b.holder && getAddress(b.holder) === S.conn.account;
        set({ boxes: b ? [b] : [], box: fixed.container, scanning: false, scanMsg: mine ? '' : 'notHolder' });
      } catch (e) { if (seq === S.scanSeq) set({ scanning: false, scanMsg: 'fail:' + (e.message || e) }); }
      return;
    }
    // 先显示上次扫描结果（节点慢时也能立刻选）；10 分钟内扫过就不再自动重扫
    const key = `boxes-${ctx.chainId}-${S.conn.account}`;
    const hit = force ? null : cache.get(key);
    const cached = Array.isArray(hit?.list) ? hit.list : null;
    if (cached?.length && !get().boxes.length) set({ boxes: cached });
    // 没有选中容器（首次 / 再次打开面板）时，默认选第一个已开通的
    if (!get().box && get().boxes.length) set({ box: get().boxes.find((b) => b.opened)?.container || get().boxes[0].container });
    if (cached && Date.now() - hit.at < 10 * 60_000) { set({ scanning: false }); return; }
    set({ scanning: true, scanMsg: '' });
    try {
      const list = await listContainers(ctx, S.conn.account, {
        cache: force ? null : cache,
        onProgress: (p) => { if (seq === S.scanSeq && p.phase === 'tokens') set({ scanMsg: 'prog:' + p.cpuIndex + ':' + p.scanned + '/' + p.max }); },
      });
      if (seq !== S.scanSeq || ctx !== S.ctx) return;
      const manual = get().boxes.filter((b) => b.manual && !list.some((x) => x.container === b.container));
      const boxes = [...list, ...manual];
      cache.set(key, { at: Date.now(), list });
      const cur = get().box;
      set({ boxes, scanning: false, scanMsg: '', box: boxes.some((b) => b.container === cur) ? cur : (boxes.find((b) => b.opened)?.container || boxes[0]?.container || '') });
    } catch (e) {
      if (seq === S.scanSeq) set({ scanning: false, scanMsg: 'fail:' + (e.message || e) });
    }
  }
  async function addBox(e) {
    e?.preventDefault?.();
    const v = get().manual.trim();
    if (!v || !S.conn) return;
    set({ adding: true, manualErr: '' });
    try {
      const b = await resolveContainer(S.ctx, v);
      if (!b.holder || getAddress(b.holder) !== S.conn.account) throw new Error('notHolder:' + b.name + ':' + (b.holder ? short(b.holder) : '—'));
      const boxes = get().boxes.some((x) => x.container === b.container) ? get().boxes : [...get().boxes, { ...b, manual: true }];
      set({ boxes, box: b.container, manual: '', adding: false });
    } catch (err) { set({ adding: false, manualErr: String(err.message || err) }); }
  }

  // —— 交易计划 ——
  /** report：用户主动进入「交易计划」这一步时才记埋点（续传、切换选项时的重算不记） */
  async function makePlan(report = false) {
    S.plan = null;
    const box = get().boxes.find((b) => b.container === get().box);
    if (!S.project || !box?.opened || !S.conn) { set({ plan: null }); return; }
    const seq = ++S.planSeq, ctx = S.ctx, container = box.container;
    set({ planBusy: true, planErr: '', planMsg: 'base', plan: null });
    try {
      let outputs = S.project.outputs, inc = null, hasBase = false;
      if (S.project.prepared && !S.project.prepared.single) {
        // 增量：只下载文本卷；存储卷按文本层里的索引判断变化
        const base = await fetchBase(ctx, container, { onProgress: (p) => { if (seq === S.planSeq) set({ planMsg: 'base:' + p.path }); } }).catch(() => null);
        if (seq !== S.planSeq) return;
        hasBase = !!base;
        // 整体重新打包：不按旧档案增量（旧卷里原样存储的 wasm 等也换成新格式），旧卷作为多余文件删除
        if (base && !get().full) { inc = await assembleIncremental(S.project.prepared, base); if (inc.outputs) outputs = inc.outputs; }
      }
      set({ planMsg: 'diff' });
      const plan = await planUpload(ctx, container, outputs, { removeLeftovers: get().rmLeft || get().full });
      if (seq !== S.planSeq) return;
      plan.inc = inc;
      plan.hasBase = hasBase;
      plan.outputs = outputs;
      // 服务费按本次节省额计（增量更新单独计）；没有要写的交易就不收。
      // 封顶 $2 / 免费门槛 $0.10 按实时币价折算；取不到实时币价时本次不收（快照可能偏差数倍，宁可少收）
      await refreshPrices();
      if (seq !== S.planSeq) return;
      plan.svc = plan.calls.length && S.project.rawFiles
        ? serviceFee({ chainKey: ctx.key, gasPrice: plan.gasPrice, nativeUsd: priceOf(ctx.key), rawFiles: S.project.rawFiles, outputs, inc })
        : null;
      if (plan.svc && !priceIsLive(ctx.key)) plan.svc = { ...plan.svc, feeWei: 0n, feeUsd: 0, free: true, capped: false, waived: true };
      S.plan = plan;
      set({ planBusy: false, planMsg: '', plan: viewOf(plan, ctx) });
      if (report) {
        track(plan.calls.length ? 'plan_shown' : 'plan_same', {
          chain: ctx.key, mode: inc?.mode || 'full', cost: usdBucket(usdOf(ctx.key, plan.costWei)),
          fee: plan.svc ? (plan.svc.waived ? 'waived' : usdBucket(plan.svc.feeUsd)) : '0',
        });
      }
    } catch (e) {
      if (seq === S.planSeq) {
        set({ planBusy: false, planMsg: '', planErr: String(e.shortMessage || e.message || e) });
        if (report) track('plan_fail', { chain: ctx.key, reason: reasonOf(e) });
      }
    }
  }
  /** 计划 → 可渲染的摘要（按文件合并分块） */
  function viewOf(p, ctx) {
    const gp = p.gasPrice;
    const rows = [];
    for (const c of p.calls) {
      const last = rows[rows.length - 1];
      if (c.op === 'appendChunk' && last?.path === c.path) { last.chunks++; last.gas += BigInt(c.gasEstimate); continue; }
      const o = p.outputs.find((x) => x.path === c.path);
      rows.push({ op: c.op, path: c.path, size: c.op === 'putFile' && o ? o.bytes.length : null, chunks: 1, gas: BigInt(c.gasEstimate) });
    }
    const l1Per = p.calls.length ? p.l1Fee / BigInt(p.calls.length) : 0n;
    const f = p.svc;
    return {
      calls: p.calls.length, files: p.todo.length, skipped: p.skipped.length, leftovers: p.leftovers,
      resume: Object.entries(p.resume || {}).map(([path, from]) => ({ path, from })),
      gas: p.gas.toString(), costWei: p.costWei.toString(), usd: usdOf(ctx.key, p.costWei),
      rows: rows.map((r) => ({ ...r, gas: r.gas.toString(), usd: usdOf(ctx.key, r.gas * gp + l1Per * BigInt(r.chunks)) })),
      inc: p.inc ? { mode: p.inc.mode, reason: p.inc.reason || '', changed: p.inc.stats?.changed?.length || 0, removed: p.inc.stats?.removed?.length || 0, delta: p.inc.stats?.delta || 0 } : null,
      hasBase: !!p.hasBase,
      fee: f ? {
        mode: f.mode, rawCount: f.rawCount, rawUsd: usdOf(ctx.key, f.rawGas * gp), packedUsd: usdOf(ctx.key, f.packedGas * gp), savedUsd: f.savedUsd,
        feeUsd: f.feeUsd, feeNative: fmtNative(f.feeWei) + ' ' + ctx.currency, free: f.free, capped: f.capped, to: f.to, waived: !!f.waived,
        price: priceOf(ctx.key), priceLive: priceIsLive(ctx.key), currency: ctx.currency,
      } : null,
      fallback: p.fallbackChange ? p.fallbackChange.to : '',
    };
  }
  function toggleRm() { set({ rmLeft: !get().rmLeft }); makePlan(); }
  function toggleFull() { set({ full: !get().full }); makePlan(); }

  // —— 上传 ——
  async function start(auto = false) {
    if (!auto) S.autoRetries = 0;
    if (!S.plan?.calls.length || S.busy || !S.conn) return;
    const plan = S.plan, ctx = S.ctx;
    // 审计 #4：签名前再核对服务费——收款地址必须是本链的固定地址，金额不超过封顶，否则中止
    if (plan.svc && plan.svc.feeWei > 0n) {
      const capWei = BigInt(Math.floor((FEE_CAP_USD / priceOf(ctx.key)) * 1e18));
      if (getAddress(plan.svc.to) !== getAddress(FEE_TO[ctx.key]) || plan.svc.feeWei > capWei) { set({ planErr: 'feeCheck' }); return; }
    }
    S.busy = true; S.abort = new AbortController();
    track(auto ? 'upload_retry' : 'upload_start', { chain: ctx.key });
    // 签名进度：主钱包两笔（按需）+ 每个文件一行；tx 行在事件里逐个点亮
    const rows = [
      { id: 'fund', kind: 'fund', status: 'wait', hash: '' },
      { id: 'auth', kind: 'auth', status: 'wait', hash: '' },
      ...get().plan.rows.map((r, i) => ({ id: 'f' + i, kind: 'file', path: r.path, op: r.op, chunks: r.chunks, gas: r.gas, status: 'wait', hash: '', sent: 0 })),
      ...(plan.svc && plan.svc.feeWei > 0n ? [{ id: 'svc', kind: 'svc', status: 'wait', hash: '', amount: fmtNative(plan.svc.feeWei) + ' ' + ctx.currency }] : []),
    ];
    set({ step: 3, run: { status: 'run', rows, filesDone: 0, err: '', cancelling: false, amount: '' }, done: null, notice: '' });
    const upd = (id, patch) => { const r = get().run; set({ run: { ...r, rows: r.rows.map((x) => (x.id === id ? { ...x, ...patch } : x)) } }); };
    const fileRow = (path) => get().run.rows.find((x) => x.kind === 'file' && x.path === path && x.status !== 'done');
    const touch = () => keys.setMeta(ctx.chainId, { holder: S.conn.account, at: Date.now() }); // 退款去向 + 活动时间
    touch();
    try {
      const res = await uploadWithOperator({
        ctx, wallet: S.conn.provider, holder: S.conn.account, plan, keys, signal: S.abort.signal,
        fee: plan.svc && plan.svc.feeWei > 0n ? { to: plan.svc.to, wei: plan.svc.feeWei } : null,
        refundOnError: false, // 出错不退款：余额与授权留给「继续上传」，主钱包不用再确认
        window: S.serial ? 1 : 8, // 出过错的上传之后逐笔发送：流水线本身可能就是出错原因（节点不收跳号等）
        onEvent: (e) => {
          if (e.t === 'operator:fund') upd('fund', { status: 'sign', amount: fmtNative(e.amount) + ' ' + ctx.currency });
          else if (e.t === 'operator:funded') upd('fund', { status: 'done', hash: e.hash });
          else if (e.t === 'operator:authorise') upd('auth', { status: 'sign' });
          else if (e.t === 'operator:authorised') upd('auth', { status: 'done', hash: e.hash });
          else if (e.t === 'tx') {
            touch();
            const r = fileRow(e.path);
            if (r) upd(r.id, { status: 'run', hash: e.hash, sent: r.sent + 1 });
          } else if (e.t === 'file') {
            const r = fileRow(e.path);
            if (r) upd(r.id, { status: 'done' });
            set({ run: { ...get().run, filesDone: e.done } });
          } else if (e.t === 'fee') upd('svc', { status: 'run' });
          else if (e.t === 'fee:paid') upd('svc', { status: 'done', hash: e.hash });
          else if (e.t === 'fee:failed') upd('svc', { status: 'skip', failed: true });
          else if (e.t === 'refund') set({ run: { ...get().run, refund: fmtNative(e.amount) + ' ' + ctx.currency } });
        },
      });
      // 主钱包不需要签的步骤（余额够 / 授权仍有效）标成「跳过」
      const r0 = get().run;
      set({ run: { ...r0, status: 'done', rows: r0.rows.map((x) => (x.kind !== 'file' && x.status === 'wait' ? { ...x, status: 'skip' } : x)) } });
      const box = get().boxes.find((b) => b.container === plan.container);
      const fv = get().plan?.fee;
      // 实际花费按本次上传的所有轮次累计：总充值 − 最后退回（续传轮次可能不再充值）
      S.acc = S.acc || { funded: 0n, txs: 0 };
      const fundedAll = S.acc.funded + res.funded, txsAll = S.acc.txs + res.txs.length;
      S.acc = { funded: 0n, txs: 0 }; // 完成后清零，下次上传重新计
      S.serial = false;
      const spentWei = fundedAll > res.refunded ? fundedAll - res.refunded : 0n;
      const spentUsd = usdOf(ctx.key, spentWei);
      const paid = res.feePaid > 0n;
      const stopped = !!S.abort?.signal.aborted && res.uploaded.length < plan.todo.length;
      track(stopped ? 'upload_stop' : 'upload_ok', { chain: ctx.key, fee: paid ? 1 : 0, verified: res.verified.every((v) => v.ok) ? 1 : 0 });
      set({
        step: res.uploaded.length || !plan.todo.length ? 4 : 3,
        done: {
          name: box?.name || '', url: 'tape://' + (box?.name || '') + '/', gateway: box?.name ? gatewayUrl(box.name) : '',
          spent: fmtNative(spentWei) + ' ' + ctx.currency, spentUsd: fmtUsd(spentUsd),
          // 比原样上传省（已扣服务费）：同一估算模型下的节省额 − 实收服务费
          saved: fv ? fmtUsd(Math.max(0, fv.savedUsd - (paid ? usdOf(ctx.key, res.feePaid) : 0))) : '—',
          fee: paid ? fmtUsd(usdOf(ctx.key, res.feePaid)) + ' · ' + fmtNative(res.feePaid) + ' ' + ctx.currency : '',
          feeLink: paid ? ctx.explorer + '/tx/' + res.feeHash : '',
          feeFree: !!fv?.free,
          txs: txsAll, txLink: ctx.explorer + '/address/' + res.operator,
          verified: res.verified.length ? res.verified.every((v) => v.ok) : null,
          bad: res.verified.filter((v) => !v.ok).map((v) => v.path),
          refunded: res.refunded ? fmtNative(res.refunded) + ' ' + ctx.currency : '',
          stopped,
        },
      });
    } catch (e) {
      if (e?.uploadResult) { S.acc = S.acc || { funded: 0n, txs: 0 }; S.acc.funded += e.uploadResult.funded; S.acc.txs += e.uploadResult.txs.length; }
      const msg = String(e.shortMessage || e.message || e);
      const busy = e?.code === OPERATOR_BUSY;
      if (!busy) S.serial = true;
      const rejected = e?.code === 4001 || e?.code === 'ACTION_REJECTED' || /reject|denied|cancel/i.test(msg);
      const r0 = get().run;
      const cur = r0.rows.find((x) => x.status === 'sign' || x.status === 'run');
      track('upload_fail', { chain: ctx.key, stage: cur?.kind || 'start', reason: rejected ? 'rejected' : busy ? 'busy' : reasonOf(e) });
      set({ run: { ...r0, status: 'error', err: rejected ? 'rejected' : busy ? 'busy' : msg, failed: cur?.id || '', rows: r0.rows.map((x) => (x === cur ? { ...x, status: 'fail' } : x)) } });
      // 节点抖动等临时错误：自动从断点继续（最多 2 次；余额与授权都还在，不需要任何确认）。钱包拒签不自动重试
      if (!rejected && !busy && (S.autoRetries || 0) < 2) {
        S.autoRetries = (S.autoRetries || 0) + 1;
        set({ run: { ...get().run, auto: S.autoRetries } });
        setTimeout(() => retry(true), 3000);
      }
    } finally {
      S.busy = false; S.abort = null;
      checkRecover();
    }
  }
  function stop() { if (S.abort) { S.abort.abort(); set({ run: { ...get().run, cancelling: true } }); } }
  /** 继续上传：重新与链上比对（已写完的跳过、写了一半的从断点续传），然后直接开始——余额与授权还在时主钱包零确认 */
  async function retry(auto = false) {
    if (S.busy) return;
    set({ step: 2 });
    await makePlan();
    if (get().step === 2 && !get().planErr && S.plan?.calls.length) start(auto);
  }

  // —— 找回余额 ——
  async function checkRecover() {
    try {
      const st = await operatorStatus(S.ctx, keys);
      if (!st || S.busy) { set({ recover: null }); return; }
      if (st.balance === 0n) { await keys.clear(S.ctx.chainId); set({ recover: null }); return; }
      set({ recover: { amount: fmtNative(st.balance) + ' ' + S.ctx.currency, address: short(st.address) } });
    } catch { /* 读不到就不提示 */ }
  }
  async function recover() {
    if (!S.conn || S.busy) return;
    set({ notice: 'recovering' });
    try {
      const r = await refundOperator({ ctx: S.ctx, keys, to: keys.getMeta(S.ctx.chainId)?.holder || S.conn.account });
      set({ notice: r.refunded ? 'recovered:' + fmtNative(r.refunded) + ' ' + S.ctx.currency : 'dust' });
    } catch (e) { set({ notice: 'recoverFail:' + (e.message || e) }); }
    checkRecover();
  }


  // —— 页面打开时：扫三条链上留在临时钱包里的余额 ——
  // 超过授权时长（2 小时）没再用的：直接用临时钱包把余额退回当初充值的地址（不用连接主钱包、不用确认）；
  // 其余（刚中断、还能续传的）在页面顶部提醒，可一键退回
  async function sweep() {
    const left = [], msgs = [];
    for (const k of DP_CHAINS) {
      const c = chainByKey(k);
      if (!keys.has(c.chainId)) continue;
      try {
        const ctx = ctxOf(k);
        const st = await operatorStatus(ctx, keys);
        if (!st) continue;
        if (st.balance === 0n) { await keys.clear(c.chainId); continue; }
        const meta = keys.getMeta(c.chainId) || {};
        const stale = meta.at && Date.now() - meta.at > OPERATOR_TTL * 1000;
        if (stale && meta.holder && !(S.busy && S.ctx.key === k)) {
          const r = await refundOperator({ ctx, keys, to: meta.holder });
          if (r.refunded) msgs.push({ k, amount: fmtNative(r.refunded) + ' ' + c.currency, to: short(meta.holder) });
          continue;
        }
        left.push({ k, chain: c.name, amount: fmtNative(st.balance) + ' ' + c.currency, holder: meta.holder || '' });
      } catch { /* 读不到就下次再说 */ }
    }
    set({ left, leftMsg: msgs.length ? JSON.stringify(msgs) : '' });
  }
  async function refundLeft(k) {
    const item = get().left.find((y) => y.k === k);
    if (!item || (S.busy && S.ctx.key === k)) return;
    const to = item.holder || S.conn?.account;
    if (!to) { comp.setState({ walletOpen: true }); return; } // 不知道退到哪：先连接钱包
    set({ left: get().left.map((y) => (y.k === k ? { ...y, busy: true } : y)) });
    try {
      const r = await refundOperator({ ctx: ctxOf(k), keys, to });
      const c = chainByKey(k);
      set({ left: get().left.filter((y) => y.k !== k), leftMsg: JSON.stringify([{ k, amount: fmtNative(r.refunded) + ' ' + c.currency, to: short(to), manual: true }]) });
    } catch (e) {
      set({ left: get().left.map((y) => (y.k === k ? { ...y, busy: false, err: String(e.message || e) } : y)) });
    }
    if (get().open) checkRecover();
  }

  return {
    mount() {
      watchInjected((list) => { S.list = list; comp.setState({ walletList: list.map((w) => ({ name: w.name, icon: w.icon || '' })) }); });
      restoreWalletConnect().then((c) => { if (c && !S.conn) onConnected(c); });
      sweep();
      // 离开页面前提醒：正在上传，或临时钱包里还留着余额
      window.addEventListener('beforeunload', (e) => {
        if (S.busy || get().recover || get().left.length) { e.preventDefault(); e.returnValue = ''; }
      });
    },
    refundLeft: (k) => () => refundLeft(k),
    dismissLeftMsg: () => set({ leftMsg: '' }),
    connect, connectWC, disconnect, open, close, setChain, scan, addBox, goStep, toggleRm, toggleFull, start: () => start(false), stop, retry: () => retry(false), recover,
    pickBox: (c) => () => { if (!S.busy) { S.planSeq++; set({ box: c, plan: null }); } },
    setManual: (e) => set({ manual: e.target.value, manualErr: '' }),
    busy: () => S.busy,
    chainName: () => S.ctx.name,
    project: () => S.project,
    txUrl: (h) => S.ctx.explorer + '/tx/' + h,
    copy: async () => {
      const d = get().done; if (!d) return;
      try { await navigator.clipboard.writeText(d.url); set({ notice: 'copied' }); } catch { set({ notice: 'copyFail' }); }
    },
    share: async () => {
      const d = get().done; if (!d) return;
      const url = d.gateway || d.url;
      try { if (navigator.share) await navigator.share({ title: d.name, url }); else { await navigator.clipboard.writeText(url); set({ notice: 'copiedGw' }); } } catch { /* 用户取消分享 */ }
    },
  };
}

/** 渲染值 */
export function dpVals(comp, x, act) {
  const d = comp.state.dp;
  const INK = '#111111', BG = '#EFEEEA', LINE = 'rgba(17,17,17,.24)';
  const seg = (on) => ({ bg: on ? INK : 'transparent', fg: on ? BG : INK, bd: on ? INK : LINE });
  const busy = act.busy();
  const v = { dpOpen: d.open };
  // 页面顶部：临时钱包余额提醒 / 自动退回结果
  v.lvOn = d.left.length > 0;
  v.lvItems = d.left.map((y) => ({ text: x.leftText(y.amount, y.chain), btn: y.busy ? x.refunding2 : y.holder ? x.refundTo(short(y.holder)) : x.refundConnect, go: act.refundLeft(y.k), dis: !!y.busy, err: y.err || '' }));
  v.lvHint = x.leftHint;
  const msgs = d.leftMsg ? JSON.parse(d.leftMsg) : [];
  v.lvMsgOn = msgs.length > 0;
  v.lvMsg = msgs.map((m) => (m.manual ? x.leftDone(m.amount, m.to) : x.leftAuto(m.amount, m.to))).join(' ');
  v.lvDismiss = act.dismissLeftMsg;
  if (!d.open) return v;
  const ctxName = act.chainName();
  v.dpStepper = x.dpSteps.map((label, i) => {
    const done = i < d.step || (i === 4 && d.step === 4), cur = i === d.step;
    const can = !busy && i < d.step && !(d.step === 4) && (i > 0 || !comp.state.wal);
    return { no: '0' + (i + 1), label, current: cur ? 'step' : undefined, go: can ? () => act.goStep(i) : null, ...seg(cur), fg: cur ? BG : done ? INK : '#6B6A66', mark: done && !cur ? '✓' : '', dis: !can };
  });
  for (let i = 0; i < 5; i++) v['dp' + i] = d.step === i;
  v.dpWallets = (comp.state.walletList || []).map((w, i) => ({ name: w.name, icon: w.icon, hasIcon: !!w.icon, noIcon: !w.icon, ini: w.name.slice(0, 2), pick: () => act.connect(i) }));
  v.dpNoWallet = !v.dpWallets.length;
  v.dpDetected = v.dpWallets.length ? x.detectedN(v.dpWallets.length) : x.detectedNone;
  v.dpAccount = comp.state.wal ? x.connectedAs(short(comp.state.wal.account), comp.state.wal.name) : '';
  v.dpChains = DP_CHAINS.map((k) => {
    const c = chainByKey(k), on = k === d.chain;
    return { full: c.name, note: c.isL2 ? x.l2Note : 'L1', on, pick: () => act.setChain(k), dis: d.fixed && !on, ...seg(on) };
  });
  v.dpFixed = d.fixed;
  v.dpBoxes = d.boxes.map((b) => {
    const on = b.container === d.box;
    const status = !b.opened ? x.boxNotOpened : b.live ? x.boxLive(new Date(b.paidUntil * 1000).toLocaleDateString(comp.state.lang === 'en' ? 'en-US' : 'zh-CN')) : x.boxOpened;
    return { name: b.name, addr: short(b.container), status, on, pick: act.pickBox(b.container), ...seg(on), sub: on ? '#B3B2AC' : '#6B6A66' };
  });
  v.dpHasBoxes = d.boxes.length > 0;
  const sm = d.scanMsg || '';
  v.dpScanText = d.scanning ? (sm.startsWith('prog:') ? x.scanProg(...sm.slice(5).split(':')) : x.scanning(ctxName))
    : sm === 'notHolder' ? x.notHolderFixed : sm.startsWith('fail:') ? x.scanFail(sm.slice(5)) : !d.boxes.length ? x.noBoxes(ctxName) : '';
  v.dpManual = d.manual;
  v.dpManualErr = d.manualErr ? (d.manualErr.startsWith('notHolder:') ? x.notHolder(...d.manualErr.split(':').slice(1)) : d.manualErr) : '';
  const box = d.boxes.find((b) => b.container === d.box);
  v.dpCanPlan = !!box?.opened && !!comp.state.wal && d.scanMsg !== 'notHolder';
  v.dpCantPlan = !v.dpCanPlan;
  v.dpPlanBtnBg = v.dpCanPlan ? INK : '#DEDDD7';
  v.dpPlanBtnFg = v.dpCanPlan ? BG : '#5F5E5A';
  v.dpRecover = d.recover ? x.recoverText(d.recover.amount, d.recover.address) : '';
  const n = d.notice || '';
  v.dpNotice = !n ? '' : n === 'recovering' ? x.recovering : n.startsWith('recovered:') ? x.recovered(n.slice(10)) : n === 'dust' ? x.dust
    : n.startsWith('recoverFail:') ? x.recoverFail + n.slice(12) : n === 'copied' ? x.copied : n === 'copiedGw' ? x.copiedGw : n === 'copyFail' ? x.copyFail : '';

  // 汇总（右栏）
  const p = d.plan;
  const proj = act.project();
  v.dpArtifacts = proj ? x.filesN(proj.outputs.filter((o) => !o.keep).length) + ' · ' + fmtBytes(proj.outputs.reduce((s, o) => s + (o.bytes?.length || 0), 0)) : '—';
  v.dpChainFull = ctxName;
  v.dpTarget = box ? box.name + (p?.inc?.mode === 'delta' ? ' · ' + x.incDiff : '') : '—';
  v.dpGas = p ? fmtGas(p.gas) : '—';
  v.dpCost = p ? '≈ ' + fmtUsd(p.usd) : '—';
  v.dpSvc = p?.fee ? (p.fee.free ? x.feeFree : fmtUsd(p.fee.feeUsd)) : '—';
  const signs = d.run ? d.run.rows.filter((r) => r.kind !== 'file' && r.status === 'done').length : 0;
  v.dpSigCount = d.run ? x.sigCount(signs) : x.sigPlan;
  v.dpReel = d.run?.status === 'run' ? 'tp-spin-run' : 'tp-spin-slow';
  v.dpCanBack = !busy && d.step > 0 && d.step < 4 && !(d.step === 1 && !comp.state.wal);
  v.dpBack = () => act.goStep(d.step - 1);
  v.dpCasLabel = (d.name || 'site').slice(0, 22) + ' · SIDE B';

  // 02 计划
  v.dpPlanBusy = d.planBusy;
  const pm = d.planMsg || '';
  v.dpPlanMsg = pm === 'diff' ? x.planDiff : pm.startsWith('base:') ? x.planBase(pm.slice(5)) : x.planBaseStart;
  v.dpPlanErr = d.planErr === 'feeCheck' ? x.feeCheckFail : d.planErr;
  v.dpHasPlan = !!p;
  if (p) {
    v.dpPlanH2 = p.calls ? x.planH2(p.calls, fmtGas(p.gas)) : x.planSame;
    v.dpPlanSame = !p.calls;
    v.dpPlanCalls = p.calls > 0;
    v.dpPlanRows = p.rows.map((r, i) => ({
      no: String(i + 1).padStart(2, '0'),
      label: r.op === 'putFile' ? r.path : r.op === 'setFallback' ? x.opFallback(r.path) : x.opRemove(r.path),
      size: r.size != null ? fmtBytes(r.size) : '',
      chunks: String(r.chunks), gas: '≈ ' + fmtGas(r.gas), usd: fmtUsd(r.usd),
    }));
    v.dpPlanTotal = { chunks: String(p.calls), gas: fmtGas(p.gas), usd: fmtUsd(p.usd) };
    const notes = [];
    if (p.inc?.mode === 'delta') notes.push(x.incNote(p.inc.changed, p.inc.removed, p.inc.delta));
    else if (p.inc?.mode === 'full' && /压实/.test(p.inc.reason)) notes.push(p.inc.reason);
    if (p.skipped) notes.push(x.skippedN(p.skipped));
    if (p.resume?.length) notes.push(x.resumeNote(p.resume.map((r) => x.resumeItem(r.path, r.from + 1)).join('、')));
    // 收费明细
    const f = p.fee;
    v.dpFeeOn = !!f;
    if (f) {
      v.dpFeeRows = [
        { k: f.mode === 'delta' ? x.feeRawDelta(f.rawCount) : x.feeRaw, val: '≈ ' + fmtUsd(f.rawUsd) },
        { k: f.mode === 'delta' ? x.feePackedDelta : x.feePacked, val: '≈ ' + fmtUsd(f.packedUsd) },
        { k: x.feeSaved, val: '≈ ' + fmtUsd(f.savedUsd), strong: true },
        { k: x.feeLine(Math.round(FEE_CAP_USD), FEE_FREE_BELOW_USD), val: f.free ? x.feeFree : (fmtUsd(f.feeUsd) + ' · ' + f.feeNative + (f.capped ? ' · ' + x.feeCapped : '')), strong: true },
        { k: x.feeChain, val: '≈ ' + fmtUsd(p.usd) },
        { k: x.feeTotal, val: '≈ ' + fmtUsd(p.usd + (f.free ? 0 : f.feeUsd)), strong: true },
      ].map((r) => ({ ...r, w: r.strong ? '700' : '400' }));
      v.dpFeeNote = (f.waived ? x.feeNoteWaived : f.free ? x.feeNoteFree : x.feeNote(getAddress(f.to))) + ' ' + (f.priceLive ? x.priceLive(f.currency, fmtUsd(f.price)) : x.priceSnapshot(f.currency, fmtUsd(f.price)));
      v.dpFeeMode = f.mode === 'delta' ? x.feeModeDelta : x.feeModeFull;
    }
    v.dpPlanNote = notes.join(' ');
    v.dpFullOn = !!p.hasBase;
    v.dpFull = d.full;
    v.dpLeft = p.leftovers.length > 0 && !d.full; // 整体重打时旧卷一律删除
    v.dpLeftLabel = x.rmLeft(p.leftovers.length, p.leftovers.slice(0, 4).join('、') + (p.leftovers.length > 4 ? '…' : ''));
    v.dpRmLeft = d.rmLeft;
  }

  // 03 签名
  if (d.run) {
    const r = d.run;
    const files = r.rows.filter((y) => y.kind === 'file');
    v.dpRunDone = String(r.filesDone);
    v.dpRunTotal = String(files.length);
    v.dpRunPct = (files.length ? (r.filesDone / files.length) * 100 : 0).toFixed(1) + '%';
    v.dpRunStatus = r.status === 'error' ? x.sigPaused : r.status === 'done' ? x.sigDone : r.cancelling ? x.sigStopping : x.sigRunning;
    v.dpRunDot = r.status === 'error' ? '#6B6A66' : r.status === 'done' ? '#111111' : '#F04D12';
    v.dpRunning = r.status === 'run';
    v.dpRunErr = r.status === 'error';
    v.dpRunErrText = r.err === 'rejected' ? x.rejected : r.err === 'busy' ? x.opBusy : x.runFail + r.err;
    v.dpRunAuto = r.status === 'error' && r.auto ? x.autoRetrying(r.auto) : ''; // 等待自动续传
    v.dpRunKeep = d.recover ? x.runKeep : x.runKeepNoBal;
    v.dpHasBal = !!d.recover;
    const link = (h) => (h ? act.txUrl(h) : '');
    v.dpRunRows = r.rows.filter((y) => y.kind === 'file' || y.status !== 'wait' || r.status === 'run').map((y) => {
      const label = y.kind === 'fund' ? x.rowFund(y.amount || '') : y.kind === 'auth' ? x.rowAuth : y.kind === 'svc' ? x.rowSvc(y.amount) : y.path;
      const sub = y.kind === 'svc' ? (y.status === 'done' ? x.stDone : y.failed ? x.svcFailed : y.status === 'run' ? x.svcSending : r.status === 'run' ? x.svcWait : x.svcNot) : y.status === 'sign' ? x.stSign : y.status === 'run' ? x.stWrite(y.sent, y.chunks) : y.status === 'done' ? x.stDone : y.status === 'skip' ? x.stSkip : y.status === 'fail' ? (r.err === 'rejected' ? x.stRejected : x.stFail) : y.kind === 'file' ? '≈ ' + fmtGas(y.gas) + ' gas' : x.stMaybe;
      return {
        label, sub, mark: y.status === 'done' ? '✓' : y.status === 'skip' ? '–' : y.status === 'fail' ? '✕' : '○',
        spin: y.status === 'sign' || y.status === 'run', noSpin: !(y.status === 'sign' || y.status === 'run'),
        hash: y.hash ? short(y.hash) + ' ↗' : '', href: link(y.hash), hasHash: !!y.hash,
        bg: y.status === 'fail' ? '#E6E5E0' : 'transparent', color: y.status === 'wait' || y.status === 'skip' ? '#6B6A66' : '#111111',
      };
    });
    v.dpRefund = r.refund ? x.refunding(r.refund) : '';
  }

  // 04 完成
  if (d.done) {
    const o = d.done;
    v.dpDoneTitle = o.stopped ? x.doneStopped : x.doneTitle;
    v.dpUrl = o.url;
    v.dpSpent = o.spentUsd;
    v.dpSpentNative = o.spent + (o.refunded ? ' · ' + x.refundedNote(o.refunded) : '');
    v.dpSaved = o.saved;
    v.dpFeePaid = o.fee ? o.fee : o.feeFree ? x.feeFree : x.svcNot;
    v.dpFeeLink = o.feeLink;
    v.dpFeeHasLink = !!o.feeLink;
    v.dpFeeNoLink = !o.feeLink;
    v.dpTxs = x.txsN(o.txs);
    v.dpTxLink = o.txLink;
    v.dpGateway = o.gateway;
    v.dpVerify = o.verified == null ? '' : o.verified ? x.verifyOk : x.verifyBad(o.bad.join('、'));
  }
  return v;
}
