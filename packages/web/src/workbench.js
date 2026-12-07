// 工作台 · 入口 2「选择站点文件」：拖入 / 选择 → 压缩前分析 → 压缩中（分阶段真实进度）→ 结果。
// 状态放在组件的 state.wb 里；本模块只提供动作与渲染值（设计稿 design/States.html 04–06、design/Flow.html 02）。

import { readZip, readFileList, readDropped, packWeb } from './pipeline.js';
import { pickJpegForPreview, previewJpeg, webpSkipReason } from './images.js';
import { pruneUnreferenced } from '@tapepack/core/src/prune.mjs';
import { tapeDataNodes } from '@tapepack/core/src/external.mjs';
import { gunzipSync } from 'fflate';
import { usesWorker } from '@tapepack/core/src/assemble.mjs';
import { estimateGasForFiles, fetchGasPriceGwei, chainCost } from '@tapepack/core/src/estimate.mjs';
import { CHAINS } from '@tapepack/core/src/chains.mjs';
import { refreshPrices, priceOf } from './prices.js';

// 输入上限 64 MB：浏览器内处理（文件、esbuild、档案同时在内存里），与 CLI readSite 默认一致。
// 32 MB 是 TapeKit 预览查看器的整站预读上限（loadSite 默认 32 MB / 2,000 文件），按上链产物算：
// 超出只是查看器打不开，浏览器扩展 / 网关按需读取不受限，所以只提示、不拦截。
export const SITE_CAP = 64 * 1024 * 1024;
export const VIEWER_CAP = { bytes: 32 * 1024 * 1024, files: 2000 };
const CHAIN_NAMES = { bnb: 'BNB Chain', xlayer: 'X Layer', base: 'Base' };

export function fmtBytes(n) {
  if (n == null) return '—';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10 * 1024 ? 2 : 1) + ' KB';
  return (n / 1024 / 1024).toFixed(2) + ' MB';
}
export function fmtUsd(v) {
  if (v == null || !isFinite(v)) return '—';
  if (v === 0) return '$0';
  return v < 0.01 ? '$' + Number(v.toPrecision(2)) : '$' + v.toFixed(2);
}
const fmtGas = (g) => Number(g).toLocaleString('en-US');

// 三链 gasPrice 一分钟内复用：原样 / 压缩后两组费用用同一组价格，节省额才可比
let pricesAt = 0, pricesP = null;
function chainPrices() {
  if (!pricesP || Date.now() - pricesAt > 60_000) {
    pricesAt = Date.now();
    pricesP = Promise.all(CHAINS.map((c) => fetchGasPriceGwei(c).then((g) => ({ chain: c, gasPriceGwei: g }), (e) => ({ chain: c, error: String(e.message || e) }))));
  }
  return pricesP;
}
/** 一组上链文件在三链上的费用（L1 数据费未计，L2 上占比极小） */
export async function costRows(files) {
  await refreshPrices(); // 币价实时（取不到时用快照）
  const est = estimateGasForFiles(files.map((f) => ({ path: f.path, bytes: f.bytes })));
  return (await chainPrices()).map((p) => (p.error ? { chain: p.chain.key, error: p.error } : chainCost(p.chain, est, { gasPriceGwei: p.gasPriceGwei, nativeUsd: priceOf(p.chain.key) })));
}

export const wbInitial = () => ({ phase: 'idle', drag: false, name: '', files: null, ana: null, keep: [], forcePrune: false, lossy: false, prev: null, prevOpen: false, prevPct: 50, prevFull: false, error: '', big: null, stages: [], cur: 0, res: null, showArt: false, showAll: false });
/** 上链产物的说明（入口 / 共享引导脚本 / 文本档案 / 存储档案 / 延后档案）；首屏档案内嵌进入口时在入口上注明 */
export function artifactDesc(o, outputs, x) {
  if (o.group !== 'loader') return (o.lazy ? x.grp[o.group === 'text' ? 'lazyText' : 'lazyStored'] : x.grp[o.group]) || o.group;
  if (o.path === 'tpk-base.js') return x.grp.base;
  const multi = outputs.some((y) => y.path === 'tpk-loader.js');
  const holder = multi ? o.path === 'tpk-loader.js' : o.path === 'index.html'; // 卷表（及内嵌档案）所在的文件
  const embedded = holder && !outputs.some((y) => y.path === 'tpk-base.js' || (y.group === 'text' && !y.lazy));
  return (o.path === 'tpk-loader.js' ? x.grp.shared : multi ? x.grp.page : x.grp.loader) + (embedded ? x.grp.embedded : '');
}
/** 报告里的加载策略 → 一句说明（开了哪些加载提速、各多花多少 gas；或为什么省钱优先没开） */
export function strategyText(st, x) {
  if (!st) return '';
  const pct = (r) => (r < 0.001 ? '<0.1%' : (r * 100).toFixed(1) + '%');
  const items = [['embed', st.embed], ['lazy', st.lazy]].filter(([, p]) => p);
  const on = items.filter(([, p]) => p.on && p.ratio != null).map(([k, p]) => x.stratOn[k](pct(p.ratio)));
  const cost = items.filter(([, p]) => p.reason === 'cost');
  if (cost.length) return [...on, x.stratCost(cost.map(([k]) => x.stratNames[k]).join(x.stratAnd), pct(Math.max(...cost.map(([, p]) => p.ratio))))].join('；');
  return on.length ? on.join('；') : x.stratNone;
}

const STAGES = ['prune', 'code', 'image', 'archive', 'verify'];

export function wbController(comp) {
  const get = () => comp.state.wb;
  const set = (patch) => comp.setState({ wb: { ...get(), ...patch } });
  // 有损效果对比用的图片地址：换站点 / 重新选择时释放
  const dropPrev = () => { const p = get().prev; if (p?.beforeUrl) { URL.revokeObjectURL(p.beforeUrl); URL.revokeObjectURL(p.afterUrl); } };
  let prevFocus = null;
  // 对比弹窗打开时把焦点移到关闭按钮（只建一次：ref 换了函数才会重跑）
  const prevRef = (el) => { if (el) el.querySelector('[data-pclose]')?.focus(); };

  async function accept(name, files) {
    const no = (error, patch) => set({ phase: 'idle', drag: false, error, ...patch });
    if (!files.length) return no('empty');
    const bytes = files.reduce((s, f) => s + f.bytes.length, 0);
    if (bytes > SITE_CAP) {
      const big = files.slice().sort((a, b) => b.bytes.length - a.bytes.length).slice(0, 5).map((f) => ({ path: f.path, size: fmtBytes(f.bytes.length) }));
      return no('tooBig', { big: { size: fmtBytes(bytes), list: big } });
    }
    if (files.some((f) => f.path.endsWith('.tpk')) || files.some((f) => f.path === 'tpack-manifest.json')) return no('packed');
    if (!files.some((f) => /^index\.html?$/i.test(f.path))) return no('noIndex');
    const pr = pruneUnreferenced(files, { gunzip: gunzipSync });
    const ana = {
      count: files.length, bytes,
      multi: files.filter((f) => /\.html?$/i.test(f.path)).length > 1,
      worker: usesWorker(files),
      dropped: pr.kept.some((f) => /^index\.html?$/i.test(f.path)) ? pr.dropped : [],
      suspect: pr.suspect ? { count: pr.dropped.length, bytes: pr.droppedBytes } : null, // 要剪大半运行时资源：默认全部保留，用户确认才剪
      tapeNodes: tapeDataNodes(files), // TapeBrowser 等直接读原始页面里的 tape-* 数据节点：压缩后读不到 → 提示
      rawGas: estimateGasForFiles(files.map((f) => ({ path: f.path, bytes: f.bytes }))).gasTotal,
      rawRows: null,
    };
    dropPrev();
    set({ phase: 'analyzed', drag: false, error: '', big: null, name, files, ana, keep: [], forcePrune: false, res: null, showAll: false, lossy: false, prev: null, prevOpen: false });
    // 费用查询走公共 RPC，不阻塞后续操作；失败只显示 —
    costRows(files).then((rows) => { if (get().files === files) set({ ana: { ...get().ana, rawRows: rows } }); }, () => {});
  }

  async function run(fn) {
    set({ phase: 'reading', error: '' });
    try { const { name, files } = await fn(); await accept(name, files); }
    catch (e) { set({ phase: 'idle', error: 'read', errMsg: String(e.message || e) }); window.__tapepackE2E = { ok: false, error: String(e.message || e) }; }
  }

  return {
    pickZip: (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { run(async () => ({ name: f.name.replace(/\.zip$/i, ''), files: readZip(await f.arrayBuffer()) })); } },
    pickDir: (e) => {
      const list = [...(e.target.files || [])]; e.target.value = '';
      if (!list.length) return;
      run(async () => ({ name: String(list[0].webkitRelativePath || 'site').split('/')[0] || 'site', files: await readFileList(list) }));
    },
    dragOver: (e) => { e.preventDefault(); if (!get().drag && (get().phase === 'idle')) set({ drag: true }); },
    dragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) set({ drag: false }); },
    drop: (e) => { e.preventDefault(); const dt = e.dataTransfer; set({ drag: false }); run(() => readDropped(dt)); },
    run,
    demo: () => run(async () => {
      // 路径写全（含 fixture-site/ 前缀）而不是运行时拼接：本站点自己打包上链时，剪枝要从这些字面量认出示例文件
      // （prune.mjs 只认字面路径；拼出来的前缀它看不到，js/lib/*.js 这类短文件名也过不了按文件名兜底的救援）
      const paths = ['fixture-site/index.html', 'fixture-site/page2.html', 'fixture-site/css/site.css', 'fixture-site/css/base.css', 'fixture-site/js/app.js', 'fixture-site/js/lib/util.js', 'fixture-site/js/lib/lazy.js', 'fixture-site/js/big-data.js', 'fixture-site/data.json', 'fixture-site/img/logo.svg', 'fixture-site/img/pixel.png', 'fixture-site/img/blob.bin'];
      const files = [];
      for (const p of paths) {
        const r = await fetch((import.meta.env.BASE_URL || '/') + p);
        if (!r.ok) throw new Error('示例文件缺 ' + p.replace(/^fixture-site\//, ''));
        files.push({ path: p.replace(/^fixture-site\//, ''), bytes: new Uint8Array(await r.arrayBuffer()) });
      }
      return { name: 'tapepack-demo', files };
    }),
    toggleKeep: (path) => () => { const k = new Set(get().keep); k.has(path) ? k.delete(path) : k.add(path); set({ keep: [...k] }); },
    reset: () => { dropPrev(); set(wbInitial()); },
    toggleArt: () => set({ showArt: !get().showArt }),
    toggleAll: () => set({ showAll: !get().showAll }),
    toggleLossy: () => set({ lossy: !get().lossy }),
    toggleForcePrune: () => set({ forcePrune: !get().forcePrune }),
    // 有损效果对比：用站点里最大的一张可处理 JPEG，按打包时同样的参数重编码，原图 / 压缩后并排拖动对比
    async previewLossy() {
      const w = get();
      prevFocus = document.activeElement;
      if (w.prev?.phase === 'done') return set({ prevOpen: true });
      if (w.prev?.phase === 'loading') return;
      const dropped = new Set(w.ana.dropped.filter((d) => !w.keep.includes(d.path)).map((d) => d.path));
      const f = pickJpegForPreview(w.files.filter((x) => !dropped.has(x.path)));
      if (!f) return set({ prev: { phase: 'none' } });
      set({ prev: { phase: 'loading', path: f.path } });
      try {
        const out = await previewJpeg(f.bytes);
        if (get().files !== w.files) return; // 期间换了站点
        const url = (b) => URL.createObjectURL(new Blob([b], { type: 'image/jpeg' }));
        set({ prev: { phase: 'done', path: f.path, before: f.bytes.length, after: out.length, beforeUrl: url(f.bytes), afterUrl: url(out) }, prevOpen: true, prevPct: 50, prevFull: false });
      } catch (e) {
        if (get().files === w.files) set({ prev: { phase: 'error', path: f.path, err: String(e.message || e) } });
      }
    },
    closePrev: () => {
      set({ prevOpen: false });
      const f = prevFocus; prevFocus = null;
      if (f && f.focus) setTimeout(() => { try { f.focus(); } catch (err) {} }, 0);
    },
    prevSlide: (e) => set({ prevPct: Number(e.target.value) }),
    // 切到 100% 时分界线回到中间、滚到画面中央，否则分界线和把手可能都在可视区外
    prevToggleFull: () => {
      const full = !get().prevFull;
      set({ prevFull: full, prevPct: 50 });
      if (full) requestAnimationFrame(() => {
        const el = document.querySelector('[data-pscroll]');
        if (el) { el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2; el.scrollTop = (el.scrollHeight - el.clientHeight) / 2; }
      });
    },
    prevRef,
    async pack() {
      const w = get();
      if (!w.files) return;
      const stages = STAGES.map((key) => ({ key, status: 'wait', pct: 0, detail: null }));
      set({ phase: 'packing', stages, cur: w.ana.bytes, error: '', prevOpen: false });
      const upd = (p) => {
        const st = get().stages.map((s) => (s.key === p.stage ? { ...s, status: p.status, pct: p.pct ?? s.pct, detail: p.detail ?? s.detail } : s));
        set({ stages: st, ...(p.bytes != null ? { cur: p.bytes } : {}) });
      };
      try {
        const r = await packWeb(w.files, { keep: w.keep, prune: w.forcePrune ? 'force' : true, lossyImages: w.lossy, onProgress: upd });
        const res = { ...r, packedRows: null };
        set({ phase: 'result', res });
        window.__tapepackE2E = { ok: true, report: r.report };
        costRows(r.outputs).then((rows) => { if (get().res === res) set({ res: { ...res, packedRows: rows } }); }, () => {});
        requestAnimationFrame(() => document.getElementById('wb-result')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
      } catch (e) {
        set({ phase: 'analyzed', error: 'pack', errMsg: String(e.message || e) });
        window.__tapepackE2E = { ok: false, error: String(e.message || e) };
      }
    },
  };
}

/** 拖到工作台以外的地方时，阻止浏览器直接打开文件（离开本页） */
export function guardWindowDrop() {
  const isFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  window.addEventListener('dragover', (e) => { if (isFiles(e)) e.preventDefault(); });
  window.addEventListener('drop', (e) => { if (isFiles(e)) e.preventDefault(); });
}

/** 渲染值 */
export function wbVals(comp, x, act) {
  const w = comp.state.wb;
  const v = { wbIdle: w.phase === 'idle' || w.phase === 'reading', wbReading: w.phase === 'reading', wbDrag: w.drag && w.phase === 'idle', wbAnalyzed: w.phase === 'analyzed', wbPacking: w.phase === 'packing', wbResult: w.phase === 'result' };
  v.wbDropTitle = v.wbDrag ? x.dropDrag : w.phase === 'reading' ? x.reading : x.dropTitle;
  v.wbZoneBg = v.wbDrag ? '#E6E5E0' : '#F7F6F3';
  v.wbReelA = w.phase === 'reading' ? 'tp-spin-run' : 'tp-spin-slow';
  v.wbReelB = w.phase === 'reading' ? 'tp-spin-run' : 'tp-spin-fast';
  v.wbError = w.error ? (w.error === 'tooBig' ? x.tooBig(w.big.size) : w.error === 'noIndex' ? x.errNoIndex : w.error === 'packed' ? x.errPacked : w.error === 'empty' ? x.errEmpty : (x.errRead + (w.errMsg ? '：' + w.errMsg : ''))) : '';
  v.wbBig = w.error === 'tooBig' ? w.big.list : [];
  v.wbHasBig = v.wbBig.length > 0;
  if (w.ana) {
    const a = w.ana;
    v.wbName = w.name;
    v.wbSummary = x.anaSum(a.count, fmtBytes(a.bytes), a.multi, a.worker);
    // 可疑（要剪大半运行时资源）且用户没确认：一个都不剪，列表按「保留」显示
    const hold = !!a.suspect && !w.forcePrune;
    const dropped = new Map(a.dropped.map((d) => [d.path, d]));
    const keep = new Set(hold ? a.dropped.map((d) => d.path) : w.keep);
    const sorted = w.files.slice().sort((p, q) => q.bytes.length - p.bytes.length);
    const row = (f) => {
      const dr = dropped.has(f.path), kept = keep.has(f.path);
      return {
        path: f.path, size: fmtBytes(f.bytes.length),
        tag: /^index\.html?$/i.test(f.path) ? ' · ' + x.anaEntry : dr ? ' · ' + (hold ? x.suspectTag : kept ? x.keptTag : x.willPrune) : '',
        pruned: dr && !hold, strike: dr && !kept ? 'line-through' : 'none', color: dr && !kept ? '#6B6A66' : '#111111',
        kept, toggle: act.toggleKeep(f.path),
      };
    };
    // 上链文件默认只列最大的 8 个，其余可展开（展开后限高滚动）；将剪枝的文件始终列出，方便勾「保留」
    const live = sorted.filter((f) => !dropped.has(f.path));
    const TOP = 8;
    v.wbRows = (w.showAll ? live : live.slice(0, TOP)).map(row);
    v.wbRowsDropped = w.files.filter((f) => dropped.has(f.path)).map(row);
    v.wbMore = live.length > TOP ? (w.showAll ? x.lessFiles : x.moreFiles(live.length - TOP) + ' ▾') : '';
    v.wbShowAll = w.showAll;
    v.wbListMax = w.showAll ? '480px' : 'none';
    v.wbToggleAll = act.toggleAll;
    v.wbSuspect = a.suspect ? x.suspectWarn(a.suspect.count, fmtBytes(a.suspect.bytes)) : '';
    v.wbExternal = a.tapeNodes?.length ? x.externalWarn([...new Set(a.tapeNodes.flatMap((n) => n.ids))].join('、')) : '';
    v.wbForceLabel = w.forcePrune ? x.unforcePrune : x.forcePrune;
    v.wbToggleForce = act.toggleForcePrune;
    // 有 JPEG 才给「有损」选项：PNG 总是无损优化，不用选——但要写出来，不然用户以为图片没人管
    v.wbHasJpeg = w.files.some((f) => /\.jpe?g$/i.test(f.path) && !dropped.has(f.path));
    const nPng = w.files.filter((f) => !dropped.has(f.path) && (/\.png$/i.test(f.path) || (/\.webp$/i.test(f.path) && !webpSkipReason(f.bytes)))).length;
    v.wbPngLine = nPng ? x.pngAuto(nPng) : '';
    v.wbLossy = w.lossy;
    v.wbToggleLossy = act.toggleLossy;
    const p = w.prev, prevPct = p?.phase === 'done' ? Math.round((1 - p.after / p.before) * 100) : 0;
    v.wbPrevBtn = p?.phase === 'loading' ? x.prevLoading : p?.phase === 'done' ? x.prevAgain : x.prevBtn;
    v.wbPrevCan = p?.phase !== 'none';
    v.wbPrevBusy = p?.phase === 'loading';
    v.wbPreview = act.previewLossy;
    v.wbPrevLine = p?.phase === 'done' ? x.prevLine(p.path, fmtBytes(p.before), fmtBytes(p.after), prevPct)
      : p?.phase === 'none' ? x.prevNone : p?.phase === 'error' ? x.prevErr + p.err : '';
    v.wbPrevOpen = !!(w.prevOpen && p?.phase === 'done');
    if (v.wbPrevOpen) {
      v.wbPrevPath = p.path;
      v.wbPrevBeforeUrl = p.beforeUrl;
      v.wbPrevAfterUrl = p.afterUrl;
      v.wbPrevBefore = x.prevOrig + ' · ' + fmtBytes(p.before);
      v.wbPrevAfter = x.prevLossy + ' · ' + fmtBytes(p.after) + ' · −' + prevPct + '%';
      v.wbPrevPct = String(w.prevPct);
      v.wbPrevLeft = w.prevPct + '%';
      v.wbPrevClip = 'inset(0 ' + (100 - w.prevPct) + '% 0 0)'; // 原图只露出分界线左边
      // 适应窗口：宽高都不超出可视区（整张图可见）；100%：原始像素，可滚动
      v.wbPrevImgMax = w.prevFull ? 'none' : '100%';
      v.wbPrevImgMaxH = w.prevFull ? 'none' : 'min(62vh, 680px)';
      v.wbPrevFullLabel = w.prevFull ? x.prevFit : x.prevFull100;
    }
    v.wbClosePrev = act.closePrev;
    v.wbPrevSlide = act.prevSlide;
    v.wbPrevToggleFull = act.prevToggleFull;
    v.wbPrevRef = act.prevRef;
    v.wbRawLine = x.rawLine(fmtGas(a.rawGas));
    v.wbRawCosts = ['bnb', 'xlayer', 'base'].map((k) => {
      const r = a.rawRows?.find((y) => y.chain === k);
      return { chain: CHAIN_NAMES[k], usd: a.rawRows ? (r && !r.error ? fmtUsd(r.totalUsd) : '—') : '…' };
    });
    v.wbPackErr = w.error === 'pack' ? x.errPack + (w.errMsg ? '：' + w.errMsg : '') : '';
  }
  if (w.phase === 'packing' || w.phase === 'result') {
    const labels = { prune: x.stPrune, code: x.stCode, image: x.stImage, archive: x.stArchive, verify: x.stVerify };
    v.wbStages = w.stages.map((s, i) => {
      let detail = '';
      if (s.key === 'prune' && s.status === 'done') detail = s.detail?.removed ? x.pruneN(s.detail.removed) : x.pruneNone;
      if (s.key === 'code' && s.status === 'done') detail = s.detail?.saved > 0 ? '−' + fmtBytes(s.detail.saved) : x.noGain;
      if (s.key === 'image') detail = s.status === 'skip' ? x.skip : s.status === 'run' ? (s.pct || 0) + '%' : s.status === 'done' ? (s.detail?.saved > 0 ? '−' + fmtBytes(s.detail.saved) : x.noGain) : '';
      if (s.key === 'archive' && s.status === 'run') detail = (s.pct || 0) + '%';
      return {
        no: '0' + (i + 1), label: labels[s.key], detail,
        mark: s.status === 'done' ? '✓' : s.status === 'skip' ? '–' : s.status === 'run' ? '' : '○',
        run: s.status === 'run', notRun: s.status !== 'run', dim: s.status === 'wait' || s.status === 'skip' ? '#6B6A66' : '#111111',
        bar: (s.key === 'archive' || s.key === 'image') && s.status === 'run', pctW: (s.pct || 0) + '%',
      };
    });
    v.wbCur = fmtBytes(w.cur);
  }
  if (w.res) {
    const rep = w.res.report;
    v.wbSavedPct = String(Math.round(rep.output.savedPct));
    v.wbGasPct = (rep.gasEstimate.savedPct < 0 ? '+' : '−') + Math.abs(rep.gasEstimate.savedPct) + '%'; // 没省反而多（高熵文件）时显示 +
    v.wbStrategy = strategyText(rep.layout?.strategy, x);
    v.wbBeforeAfter = fmtBytes(rep.input.bytes) + ' → ' + fmtBytes(rep.output.bytes);
    v.wbDirect = fmtBytes(rep.input.bytes) + ' · ' + x.filesN(rep.input.files);
    v.wbWith = fmtBytes(rep.output.bytes) + ' · ' + x.filesN(rep.output.files);
    v.wbBarW = Math.max(1, Math.min(100, rep.output.ratio * 100)).toFixed(1) + '%';
    v.wbViewerWarn = rep.output.bytes > VIEWER_CAP.bytes || rep.output.files > VIEWER_CAP.files ? x.viewerWarn(fmtBytes(rep.output.bytes), rep.output.files) : '';
    const raw = w.ana?.rawRows, packed = w.res.packedRows;
    const save = (k) => {
      const a = raw?.find((y) => y.chain === k), b = packed?.find((y) => y.chain === k);
      return a && b && !a.error && !b.error ? a.totalUsd - b.totalUsd : null;
    };
    v.wbChainLabel = x.chainSave(CHAIN_NAMES.bnb);
    v.wbChainSave = raw && packed ? fmtUsd(save('bnb')) : '…';
    v.wbOtherSave = raw && packed ? ['xlayer', 'base'].map((k) => CHAIN_NAMES[k] + ' ' + fmtUsd(save(k))).join(' · ') : x.costPending;
    v.wbArtifacts = w.res.outputs.map((o) => ({ path: o.path, size: fmtBytes(o.bytes.length), desc: artifactDesc(o, w.res.outputs, x) }));
    v.wbShowArt = w.showArt;
    v.wbArtLabel = x.artifacts(w.res.outputs.length) + (w.showArt ? ' ▴' : ' ▾');
  }
  return v;
}
