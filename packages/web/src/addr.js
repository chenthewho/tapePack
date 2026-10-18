// 工作台 · 入口 1「测试你的站点」：站点名 / 容器地址 → 读链上文件（进度、停止、断点续读、换 RPC）→ 压缩 → 能省多少。
// 状态放在组件的 state.ad 里（设计稿 design/States.html 01–03、design/Main.html「能省多少」）。

import { getAddress } from 'ethers';
import { chainContext, chainKeyOf, resolveContainer, siteState, readSiteFile } from '@tapepack/core/src/onchain.mjs';
import { CHAINS } from '@tapepack/core/src/chains.mjs';
import { packWeb, outputsToZip } from './pipeline.js';
import { costRows, fmtBytes, fmtUsd, SITE_CAP, saveAs, artifactDesc, zipNameOf, strategyText } from './workbench.js';
import { track } from './meter.js';

const ADDR = /^0x[0-9a-fA-F]{40}$/;
const READERS = 4; // 并发读文件数（每个文件内部的分段读取另有并发）
// 公共节点偶尔挂起不回：每次请求 15 秒超时，由 rpcClient 换节点重试
const timedFetch = (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });

/** 链上下文；shift 把节点表轮换几位（「换一个 RPC」） */
function ctxFor(key, shift = 0) {
  const urls = chainContext(key).rpc.urls;
  const k = shift % urls.length;
  return chainContext(key, { rpcUrls: [...urls.slice(k), ...urls.slice(0, k)], fetchImpl: timedFetch });
}

const fail = (kind, msg) => Object.assign(new Error(msg || kind), { kind });
const short = (a) => a.slice(0, 6) + '…' + a.slice(-4);

export const adInitial = () => ({ phase: 'idle', err: null, chain: '', name: '', container: '', total: 0, done: 0, bytes: 0, recent: [], inflight: [], res: null, tape: null, shift: 0, showDetail: false });

export function adController(comp) {
  const get = () => comp.state.ad;
  const set = (patch) => comp.setState({ ad: { ...get(), ...patch } });
  let job = null; // { id, input, ctx, container, st, got: Map, stop }

  /** 输入 → { ctx, container, name, st }；站点名按区号定链，容器地址在三条链上依次探测 */
  async function locate(input, shift) {
    const s = String(input).trim().replace(/^(web\+)?tape:\/\//i, '').replace(/\/.*$/, '');
    if (!s) throw fail('invalid');
    if (ADDR.test(s)) {
      const container = getAddress(s);
      for (const c of CHAINS) {
        const ctx = ctxFor(c.key, shift);
        const st = await siteState(ctx, container).catch((e) => { if (e.rpc) return null; throw e; });
        if (st?.files.size) return { ctx, container, name: short(container), st };
      }
      throw fail('notFound');
    }
    let key;
    try { key = chainKeyOf(s); } catch { throw fail('invalid'); }
    const ctx = ctxFor(key, shift);
    let info;
    try { info = await resolveContainer(ctx, s); } catch (e) { if (e.rpc || /站点名|不属于/.test(e.message)) throw fail('notFound'); throw e; }
    const st = await siteState(ctx, info.container);
    if (!st.files.size) throw fail('notFound');
    return { ctx, container: info.container, name: info.name, st };
  }

  async function run(resume) {
    const id = {};
    const input = resume ? job.input : comp.state.addr;
    if (!resume) job = { id, input, got: new Map(), stop: false };
    else { job.id = id; job.stop = false; }
    const alive = () => job.id === id && !job.stop;
    set({ phase: 'locating', err: null, res: null, tape: null, recent: resume ? get().recent : [] });
    try {
      if (!job.st || resume === 'rpc') {
        const loc = await locate(input, get().shift);
        if (job.id !== id) return;
        if (job.stop) throw fail('stopped');
        Object.assign(job, loc);
      }
      const { ctx, container, st } = job;
      const paths = [...st.files.keys()];
      const total = paths.reduce((s, p) => s + st.files.get(p).size, 0);
      set({ chain: ctx.name, name: job.name, container, total: paths.length });
      // 已经是 TapePack 站点：不必再压缩，引导去上传新版本（自动增量）
      if (paths.some((p) => p.endsWith('.tpk'))) {
        set({ phase: 'tape', tape: { files: paths.length, bytes: total } });
        track('check_tape', { chain: ctx.key });
        return;
      }
      if (total > SITE_CAP) throw fail('tooBig', fmtBytes(total));
      if (!paths.some((p) => /^index\.html?$/i.test(p))) throw fail('noIndex');

      set({ phase: 'reading', done: job.got.size, bytes: [...job.got.values()].reduce((s, b) => s + b.length, 0), inflight: [] });
      const todo = paths.filter((p) => !job.got.has(p));
      let next = 0, err = null;
      await Promise.all(Array.from({ length: Math.min(READERS, todo.length) }, async () => {
        while (next < todo.length && !err && alive()) {
          const p = todo[next++];
          if (job.id === id) set({ inflight: [...get().inflight, p] });
          try {
            const b = await readSiteFile(ctx, container, p, st.files.get(p));
            if (job.id !== id) return;
            job.got.set(p, b);
            const a = get();
            set({ done: job.got.size, bytes: a.bytes + b.length, recent: [...a.recent, p].slice(-3), inflight: a.inflight.filter((q) => q !== p) });
          } catch (e) { err = err || e; }
        }
      }));
      if (job.id !== id) return;
      if (job.stop) throw fail('stopped');
      if (err) throw err;

      // —— 压缩，并按同一组 gas 价格算「原样」与「TapePack」两种费用 ——
      set({ phase: 'packing' });
      const files = paths.map((p) => ({ path: p, bytes: job.got.get(p) }));
      const r = await packWeb(files).catch((e) => { throw fail('pack', String(e.message || e)); });
      if (job.id !== id) return;
      const [raw, packed] = await Promise.all([costRows(files), costRows(r.outputs)]).catch(() => [null, null]);
      const pick = (rows) => rows?.find((y) => y.chain === ctx.key && !y.error);
      const a = pick(raw), b = pick(packed);
      const res = { ...r, files, chainKey: ctx.key, usd: a && b ? a.totalUsd - b.totalUsd : null };
      set({ phase: 'done', res, showDetail: false });
      track('check_ok', { chain: ctx.key });
      comp._onAddrResult?.();
    } catch (e) {
      if (job.id !== id) return;
      const kind = e.kind || (e.rpc ? 'notFound' : 'rpc');
      set({ phase: 'error', err: { kind, msg: kind === 'rpc' ? String(e.message || e).slice(0, 140) : e.message } });
      track('check_fail', { reason: kind });
    }
  }

  return {
    start: (e) => { e?.preventDefault?.(); if (!String(comp.state.addr).trim()) return set({ phase: 'error', err: { kind: 'invalid' } }); track('check_site'); run(false); },
    stop: () => { if (job) job.stop = true; },
    resume: () => { if (job) run(true); },
    switchRpc: () => { if (job) { set({ shift: get().shift + 1 }); run('rpc'); } },
    reset: () => { if (job) job.id = {}; job = null; set(adInitial()); },
    toggleDetail: () => set({ showDetail: !get().showDetail }),
    download: () => { const r = get().res; if (r) saveAs(zipNameOf(get().name), outputsToZip(r.outputs, r.report), 'application/zip'); },
    downloadFile: (o) => () => saveAs(o.path, o.bytes),
    /** 重新上传要用的东西（Deploy 流程用） */
    target: () => (job && get().res ? { chainKey: job.ctx.key, container: job.container, name: job.name, byName: !ADDR.test(String(job.input).trim()), res: get().res } : null),
  };
}

/** 渲染值 */
export function adVals(comp, x, act) {
  const a = comp.state.ad;
  const v = {
    adBusy: a.phase === 'locating' || a.phase === 'reading' || a.phase === 'packing',
    adCounting: a.phase === 'reading', adErrOn: a.phase === 'error', adTapeOn: a.phase === 'tape',
  };
  v.adStage = a.phase === 'locating' ? x.adLocating : a.phase === 'packing' ? x.adPacking : '';
  v.adNotCounting = v.adBusy && !v.adCounting;
  v.adDone = String(a.done);
  v.adTotal = String(a.total);
  v.adLine = x.adRead(a.done, a.total, fmtBytes(a.bytes), a.chain);
  v.adPctW = (a.total ? (a.done / a.total) * 100 : 0).toFixed(1) + '%';
  v.adRecent = [
    ...a.recent.map((p) => ({ p, mark: '✓', color: '#6B6A66' })),
    ...(a.phase === 'reading' && a.inflight.length ? [{ p: a.inflight[0], mark: '…', color: '#111111' }] : []),
  ];
  v.adCanStop = a.phase === 'reading' || a.phase === 'locating';
  if (a.err) {
    const k = a.err.kind;
    const t = x.adErr[k] || x.adErr.rpc;
    v.adErrTitle = t[0];
    v.adErrBody = k === 'tooBig' ? t[1](a.err.msg) : k === 'rpc' || k === 'pack' ? t[1] + (a.err.msg ? '（' + a.err.msg + '）' : '') : t[1];
    v.adErrProg = (k === 'rpc' || k === 'stopped') && a.total ? x.adGot(a.done, a.total) : '';
    v.adCanResume = k === 'rpc' || k === 'stopped';
    v.adResumeLabel = k === 'stopped' ? x.adContinue : x.adResume;
  }
  if (a.tape) v.adTapeLine = x.adTapeLine(a.tape.files, fmtBytes(a.tape.bytes), a.chain, a.name);
  if (a.res) {
    const rep = a.res.report;
    v.adGain = rep.gasEstimate.savedPct > 0;
    v.adH3 = v.adGain ? x.resH3 : x.adNoGain;
    v.adUsd = a.res.usd == null ? '—' : fmtUsd(Math.max(0, a.res.usd));
    v.adChainTag = a.chain + ' · ' + x.autoDetected;
    v.adCurSize = fmtBytes(rep.input.bytes) + ' · ' + x.filesN(rep.input.files);
    v.adNewSize = fmtBytes(rep.output.bytes) + ' · ' + x.filesN(rep.output.files);
    v.adBarW = Math.max(1, Math.min(100, rep.output.ratio * 100)).toFixed(1) + '%';
    v.adShown = a.name;
    v.adStrategy = strategyText(rep.layout?.strategy, x);
    // 压缩明细：链上原文件（剪枝的标出）与上链产物
    v.adDetailOpen = a.showDetail;
    v.adDetailLabel = x.adDetail + (a.showDetail ? ' ▴' : ' ▾');
    const pruned = new Set(rep.pruned?.files || []);
    v.adSrcHead = x.adSrcHead(rep.input.files, fmtBytes(rep.input.bytes)) + (pruned.size ? ' · ' + x.adPrunedN(pruned.size, fmtBytes(rep.pruned.bytes)) : '');
    v.adSrcRows = a.res.files.slice().sort((p, q) => q.bytes.length - p.bytes.length).map((f) => ({
      path: f.path, size: fmtBytes(f.bytes.length), tag: pruned.has(f.path) ? x.adPrunedTag : '',
      color: pruned.has(f.path) ? '#6B6A66' : '#EFEEEA', strike: pruned.has(f.path) ? 'line-through' : 'none',
    }));
    v.adOutHead = x.adOutHead(rep.output.files, fmtBytes(rep.output.bytes));
    v.adOutRows = a.res.outputs.map((o) => ({ path: o.path, size: fmtBytes(o.bytes.length), desc: artifactDesc(o, a.res.outputs, x), dl: act.downloadFile(o) }));
  }
  return v;
}
