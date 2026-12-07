// 浏览器端压缩管线：与 CLI（core/optimize+pack）同一套逻辑——
//   文件集 → L1 优化（esbuild-wasm + 纯文本压缩）→ 分组装配（assemble.mjs 共用）
//   → tpk 编码（CompressionStream gzip）→ loader 渲染 → 报告
// 图片优化用 wasm 编码器（images.js：PNG 无损重压；JPEG 有损需用户勾选），CLI 那边是 sharp。

import * as esbuild from 'esbuild-wasm';
import wasmUrl from 'esbuild-wasm/esbuild.wasm?url';
import { unzipSync, gunzipSync, gzipSync } from 'fflate';
import { encodeTpk, extractAll } from '@tapepack/core/src/tpk.mjs';
import { renderEntries, renderBootJs, splitBigFiles, splitGroups, BOOT_PATH, G_LAZY } from '@tapepack/core/src/assemble.mjs';
import { assembleArchive } from '@tapepack/core/src/archive.mjs';
import { strategyOptions, planLazy, strategySummary } from '@tapepack/core/src/strategy.mjs';
import { minifyHtml, minifySvg, minifyJson } from '@tapepack/core/src/text-min.mjs';
import { optimizeImages } from './images.js';
import { APP_VERSION } from './changelog.js';
import { pruneUnreferenced } from '@tapepack/core/src/prune.mjs';
import { pinnedFiles } from '@tapepack/core/src/sri.mjs';
import { estimateGasForFiles } from '@tapepack/core/src/estimate.mjs';
import loaderTemplate from '@tapepack/core/src/loader-template.html?raw';

let esbuildReady = null;
/**
 * 在主线程取 wasm 并编译，再把编译好的模块交给 esbuild 的 Worker。
 * 不能让 Worker 自己按地址下载：站点上链后 assets/esbuild-*.wasm 在 TapePack 档案里，只有主线程的 fetch
 * 经 loader 从档案应答，Worker 里的 fetch 直接打到网关 → 404「Failed to download」（2026-10-17 在
 * 1-2-344.tapekit.org 实测：主线程 200 / 13.98 MB，Worker 404）。
 */
function esb() {
  if (!esbuildReady) {
    esbuildReady = (async () => {
      const r = await fetch(wasmUrl);
      if (!r.ok) throw new Error('压缩引擎加载失败（HTTP ' + r.status + '）');
      const wasmModule = await WebAssembly.compile(await r.arrayBuffer());
      await esbuild.initialize({ wasmModule, worker: true });
      return esbuild;
    })().catch((e) => { esbuildReady = null; throw e; }); // 失败可重试
  }
  return esbuildReady;
}

const SRI_ALG = { sha256: 'SHA-256', sha384: 'SHA-384', sha512: 'SHA-512' };
async function sriDigest(alg, u8) {
  const h = new Uint8Array(await crypto.subtle.digest(SRI_ALG[alg], u8));
  let s = ''; for (const x of h) s += String.fromCharCode(x);
  return btoa(s);
}

// 文本进档案前会 gzip：JS / CSS 按 gzip 后的大小比较（已压缩过的代码再 minify，原始字节略小、gzip 后常更大；同 CLI）
const gzLen = (u8) => gzipSync(u8, { level: 9 }).length;
const gzSmaller = (out, orig) => out.length > 0 && gzLen(out) < gzLen(orig);

export async function gzipU8(u8) {
  const stream = new Blob([u8]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** zip → 文件集（目录条目与 macOS 垃圾跳过；统一顶层目录下钻） */
export function readZip(buf) {
  const un = unzipSync(new Uint8Array(buf));
  const out = [];
  for (const [p, b] of Object.entries(un)) {
    if (p.endsWith('/')) continue; // 目录条目：不是文件
    const clean = p.replace(/^\/+/, '');
    if (!clean || clean.startsWith('__MACOSX')) continue;
    if (clean.split('/').some((seg) => seg.startsWith('.'))) continue; // 任意一级的点开头（.git/.DS_Store/.preview 等）
    out.push({ path: clean, bytes: b });
  }
  return normalizeRoot(out);
}

const skipPath = (p) => !p || p.startsWith('__MACOSX') || p.split('/').some((seg) => seg.startsWith('.') || seg === 'node_modules');

/** 选择的文件夹（<input webkitdirectory> 的 FileList）→ 文件集；与 zip 同样跳过点开头 / node_modules、下钻统一顶层目录 */
export async function readFileList(list) {
  const out = [];
  for (const f of list) {
    const rel = String(f.webkitRelativePath || f.name).replace(/^\/+/, '');
    if (skipPath(rel)) continue;
    out.push({ path: rel, bytes: new Uint8Array(await f.arrayBuffer()) });
  }
  return normalizeRoot(out);
}

/**
 * 拖入的内容 → { name, files }：单个 zip 按 zip 解；文件夹逐级读取目录项。
 * @param {DataTransfer} dt
 */
export async function readDropped(dt) {
  const entries = [...(dt.items || [])].map((i) => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null)).filter(Boolean);
  const zips = [...(dt.files || [])].filter((f) => /\.zip$/i.test(f.name));
  if (zips.length === 1 && (entries.length <= 1)) return { name: zips[0].name.replace(/\.zip$/i, ''), files: readZip(await zips[0].arrayBuffer()) };
  const out = [];
  const fileOf = (e) => new Promise((res, rej) => e.file(res, rej));
  const readAll = (dir) => new Promise((res, rej) => {
    const r = dir.createReader(), acc = [];
    const next = () => r.readEntries((batch) => { if (!batch.length) res(acc); else { acc.push(...batch); next(); } }, rej);
    next();
  });
  const walk = async (e, prefix) => {
    const p = prefix + e.name;
    if (skipPath(p)) return;
    if (e.isFile) out.push({ path: p, bytes: new Uint8Array(await (await fileOf(e)).arrayBuffer()) });
    else if (e.isDirectory) for (const c of await readAll(e)) await walk(c, p + '/');
  };
  for (const e of entries) await walk(e, '');
  const name = entries.length === 1 && entries[0].isDirectory ? entries[0].name : 'site';
  return { name, files: normalizeRoot(out) };
}

/** 若没有根级 index.html 且所有文件共享同一个顶层目录，则下钻该目录 */
function normalizeRoot(files) {
  if (files.some((f) => /^(index\.html?|tpack-manifest\.json)$/i.test(f.path))) return files;
  const tops = new Set(files.map((f) => f.path.split('/')[0]));
  if (tops.size === 1 && files.every((f) => f.path.includes('/'))) {
    const top = [...tops][0];
    return files.map((f) => ({ ...f, path: f.path.slice(top.length + 1) }));
  }
  return files;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

async function vfsBundle(entryPath, filesMap) {
  // 虚拟文件系统插件：让 esbuild-wasm 能打包内存里的模块图
  const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '');
  const plugin = {
    name: 'tpk-vfs',
    setup(b) {
      b.onResolve({ filter: /.*/ }, (args) => {
        if (args.kind === 'entry-point') return { path: args.path, namespace: 'tpk' };
        if (!/^(\.{1,2}\/)/.test(args.path)) return { path: args.path, namespace: 'tpk-external', external: true };
        let joined;
        try { joined = new URL(args.path, 'https://t.invalid/' + dirOf(args.importer)).pathname.replace(/^\/+/, ''); } catch { return null; }
        const cand = joined.endsWith('.js') || joined.endsWith('.mjs') || joined.endsWith('.json') ? joined : joined + '.js';
        if (filesMap.has(cand)) return { path: cand, namespace: 'tpk' };
        if (filesMap.has(cand + 'on')) return { path: cand + 'on', namespace: 'tpk' }; // .js → .json
        return { path: args.path, namespace: 'tpk-missing', external: true };
      });
      b.onLoad({ filter: /.*/, namespace: 'tpk' }, (args) => {
        const ext = args.path.slice(args.path.lastIndexOf('.') + 1);
        return { contents: dec.decode(filesMap.get(args.path)), loader: ext === 'json' ? 'json' : 'js' };
      });
    },
  };
  return esbuild.build({
    entryPoints: [entryPath], bundle: true, minify: true, write: false, format: 'esm', splitting: false,
    charset: 'utf8', metafile: true, plugins: [plugin], logLevel: 'silent',
  });
}

/**
 * 浏览器端打包。files: [{path, bytes}]，返回与 CLI pack 相同结构的产物与报告。
 * @param {{ preset?, single?, prune?: boolean | 'force', keep?: string[], lossyImages?: boolean, onProgress?: (p: { stage: 'prune'|'code'|'image'|'archive'|'verify', status: 'run'|'done'|'skip', pct?: number, bytes?: number, detail?: object }) => void }} [opts]
 *   keep：剪枝会剔除、但用户选择保留的路径；lossyImages：JPEG 允许有损重编码；onProgress：工作台「压缩中」各阶段进度
 */
export async function packWeb(files, { preset = 'balanced', single = false, prune = true, keep = [], strategy = 'auto', lossyImages = false, onProgress = () => {} } = {}) {
  if (!files.some((f) => /^index\.html?$/i.test(f.path))) throw new Error('站点缺少根 index.html');
  const rawFiles = files;
  const before = files.reduce((s, f) => s + f.bytes.length, 0);
  const nInput = files.length;
  const total = (list) => list.reduce((s, f) => s + f.bytes.length, 0);
  const es = await esb();

  // —— 引用图剪枝：README、孤儿资源、源码目录等不上链（默认开；keep 里的路径照样保留）——
  onProgress({ stage: 'prune', status: 'run', bytes: before });
  let pruned = [], pruneSuspect = null;
  if (prune) {
    const r = pruneUnreferenced(files, { gunzip: gunzipSync });
    // 要剪掉大半运行时资源：多半是站点用了扫描不到的加载方式（见 prune.mjs），默认全部保留；prune: 'force' 时照剪
    if (r.suspect && prune !== 'force') pruneSuspect = { count: r.dropped.length, bytes: r.droppedBytes };
    else if (r.kept.some((f) => /^index\.html?$/i.test(f.path))) {
      const keepSet = new Set(keep);
      files = [...r.kept, ...files.filter((f) => keepSet.has(f.path) && !r.kept.includes(f))];
      pruned = r.dropped.filter((d) => !keepSet.has(d.path));
    }
  }
  onProgress({ stage: 'prune', status: 'done', bytes: total(files), detail: { removed: pruned.length, bytes: pruned.reduce((s, d) => s + d.bytes, 0) } });
  onProgress({ stage: 'code', status: 'run' });

  const map = new Map(files.map((f) => [f.path, f.bytes]));
  const stages = [];
  // 被哈希固定的文件（SRI integrity / CSP 哈希，见 core/sri.mjs）保持原字节：优化期间先拿出来，图片之后原样放回（同 CLI）
  const held = new Map();
  for (const p of await pinnedFiles(map, sriDigest)) { held.set(p, map.get(p)); map.delete(p); }
  if (held.size) stages.push({ stage: 'pinned', files: [...held.keys()] });

  // 1) JS：每页模块入口 bundle（多入口共享代码时不打包；失败则退化为整文件 minify），其余 js minify
  const htmls = [...map.keys()].filter((p) => /\.html?$/i.test(p));
  const entryRe = /<script\b[^>]*type=["']module["'][^>]*\bsrc=["']([^"']+)["'][^>]*>/gi;
  const entries = new Set();
  let multiEntryPage = false; // 一个页面挂多个模块入口
  for (const h of htmls) {
    const dir = h.includes('/') ? h.slice(0, h.lastIndexOf('/') + 1) : '';
    const onPage = new Set();
    let m;
    while ((m = entryRe.exec(dec.decode(map.get(h))))) {
      if (/^(data:|blob:|https?:)/i.test(m[1])) continue;
      const p = new URL(m[1], 'https://t.invalid/' + dir).pathname.replace(/^\/+/, '');
      if (map.has(p) && /\.m?js$/i.test(p)) onPage.add(p);
      // 只打包还没打包过的源码入口（含相对路径的静态 import）；Vite 等构建产物不二次打包（保持懒加载语义，与 CLI 一致）
      if (map.has(p) && /(?:\bimport\s*[\w{*\s,]*\bfrom\s*|\bimport\s*)["']\.{1,2}\//.test(dec.decode(map.get(p)))) entries.add(p);
    }
    if (onPage.size > 1) multiEntryPage = true;
  }
  // 先各自打包，从 metafile 看吸进了哪些模块。一个页面多个入口、或多个入口共享模块（含入口互相引用）时，
  // 各自打包会把共享代码复制多份、共享模块的状态也会分裂——整站只压缩不打包（与 CLI core/optimize.mjs 一致）
  const bundles = new Map();
  for (const p of entries) {
    try {
      const r = await vfsBundle(p, map);
      bundles.set(p, { bytes: new Uint8Array(r.outputFiles[0].contents), inputs: Object.keys(r.metafile.inputs) });
    } catch { /* 打包失败：下面按普通文件 minify */ }
  }
  const seen = new Map();
  for (const { inputs } of bundles.values()) for (const k of inputs) seen.set(k, (seen.get(k) || 0) + 1);
  if (multiEntryPage || [...seen.values()].some((n) => n > 1)) bundles.clear();
  let jsIn = 0, jsOut = 0;
  for (const [p, { bytes }] of bundles) { jsIn += map.get(p).length; jsOut += bytes.length; map.set(p, bytes); }
  for (const [p, b] of map) {
    if (/\.m?js$/i.test(p) && !bundles.has(p)) {
      jsIn += b.length;
      const t = await es.transform(dec.decode(b), { minify: true, loader: 'js', charset: 'utf8' });
      const out = enc.encode(t.code);
      const better = gzSmaller(out, b);
      jsOut += better ? out.length : b.length;
      if (better) map.set(p, out);
    }
  }
  if (jsIn) stages.push({ stage: 'js', filesIn: bundles.size, bytesIn: jsIn, bytesOut: jsOut, saved: jsIn - jsOut });

  // 2) CSS / HTML / JSON / SVG（纯函数压缩，永不变大）
  for (const [p, b] of map) {
    const ext = p.slice(p.lastIndexOf('.') + 1).toLowerCase();
    try {
      if (ext === 'css') { const t = await es.transform(dec.decode(b), { minify: true, loader: 'css', charset: 'utf8' }); const o = enc.encode(t.code); if (gzSmaller(o, b)) map.set(p, o); }
      else if (ext === 'json') { const o = enc.encode(minifyJson(dec.decode(b))); if (o.length < b.length) map.set(p, o); }
      else if (ext === 'svg') { const o = enc.encode(minifySvg(dec.decode(b))); if (o.length < b.length) map.set(p, o); }
      else if (/^html?$/.test(ext)) { const o = enc.encode(minifyHtml(dec.decode(b))); if (o.length < b.length) map.set(p, o); }
    } catch { /* 保真优先：压不动的保持原样 */ }
  }

  const afterCode = total([...map.values(), ...held.values()].map((bytes) => ({ bytes }))); // 含原样保留的固定文件
  onProgress({ stage: 'code', status: 'done', bytes: afterCode, detail: { saved: total(files) - afterCode, js: jsIn - jsOut } });

  // 3) 图片：Worker 里逐张编码，只换变小的（没有图片 / 编码器加载失败都只是跳过）
  onProgress({ stage: 'image', status: 'run', pct: 0 });
  const img = await optimizeImages(map, { lossy: lossyImages, onProgress: (q) => onProgress({ stage: 'image', status: 'run', pct: Math.round((q.done / q.total) * 100), bytes: afterCode - q.bytes }) });
  if (img.count) stages.push({ stage: 'image', filesIn: img.count, improved: img.improved, bytesIn: img.bytesIn, bytesOut: img.bytesOut, saved: img.bytesIn - img.bytesOut, lossy: lossyImages });
  for (const [p, b] of held) map.set(p, b);
  const optimized = [...map.entries()].map(([p, bytes]) => ({ path: p, bytes }));
  onProgress(img.count
    ? { stage: 'image', status: 'done', pct: 100, bytes: total(optimized), detail: { saved: img.bytesIn - img.bytesOut, count: img.count } }
    : { stage: 'image', status: 'skip', detail: { skipped: img.skipped.length, error: img.error } });

  // 4) 大文件分片 + 分组多卷 → loader
  onProgress({ stage: 'archive', status: 'run', pct: 5 });
  const { files: splitFiles, splits } = splitBigFiles(optimized);
  // loader 渲染段进档案首位（gzip 文本组）；index.html 只留引导段
  // 加载策略（与 CLI 同一套，见 strategy.mjs）：按多花的 gas 占比为这个站点选；延后支持只在分出延后卷时保留，
  // 增量基准（链上）里已有延后卷时在 assembleIncremental 里重建渲染段
  const S = strategyOptions({ strategy });
  const textGzBytes = (await gzipU8(new Uint8Array(await new Blob(splitGroups(optimized).text.map((f) => f.bytes)).arrayBuffer()))).length;
  const lazyPlan = single ? { on: false, lazy: false, reason: 'single' } : planLazy(optimized, { lazy: S.lazy, costRatio: S.costRatio, textGzBytes });
  const lazyRuntime = !single && lazyPlan.on;
  splitFiles.unshift({ path: BOOT_PATH, bytes: await bootBytes(optimized, lazyRuntime) });
  onProgress({ stage: 'archive', status: 'run', pct: 30 });
  // 组装所需的中间结果留给增量更新复用（选好容器后按链上现有档案重新组装，见 assembleIncremental）
  const prepared = { optimized, splitFiles, single, lazyRuntime, lazy: lazyPlan.lazy, embedMax: S.embedMax, costRatio: S.costRatio };
  const { deliverables, groups, embedded, embedPlan } = await assembleSite(prepared);
  const after = deliverables.reduce((s, o) => s + o.bytes.length, 0);
  onProgress({ stage: 'archive', status: 'done', pct: 100, bytes: after });

  // 5) 校验：把档案解回来，逐个比对文件（站点文件 + loader 渲染段）
  onProgress({ stage: 'verify', status: 'run' });
  await verifyArchive(deliverables, embedded, splitFiles, single);
  onProgress({ stage: 'verify', status: 'done' });
  // 原样上链的费用按原始输入算（剪枝前）
  const naive = estimateGasForFiles(rawFiles.map((f) => ({ path: f.path, bytes: f.bytes })));
  const packed = estimateGasForFiles(deliverables.map((o) => ({ path: o.path, bytes: o.bytes })));

  const report = {
    tool: 'tapepack-web', version: APP_VERSION, preset, single,
    input: { files: nInput, bytes: before },
    pruned: { count: pruned.length, bytes: pruned.reduce((s, d) => s + d.bytes, 0), files: pruned.map((d) => d.path), ...(pruneSuspect ? { suspect: pruneSuspect } : {}) },
    stages,
    output: {
      files: deliverables.length, bytes: after,
      ratio: +(after / before).toFixed(4), savedPct: Math.round((1 - after / before) * 1000) / 10,
      filesList: deliverables.map((o) => ({ path: o.path, bytes: o.bytes.length, group: o.group })),
      loaderBytes: deliverables.filter((o) => o.group === 'loader').reduce((s, o) => s + o.bytes.length, 0),
    },
    gasEstimate: { naive: naive.gasTotal, packed: packed.gasTotal, savedPct: Math.round((1 - Number(packed.gasTotal) / Number(naive.gasTotal)) * 1000) / 10 },
    layout: { strategy: strategySummary(S.mode, lazyPlan, embedPlan) },
  };
  return { outputs: deliverables, report, groups, prepared };
}

/** 产物自检：各卷（含内嵌进入口的卷）解出的条目与组装前的文件逐字节一致 */
async function verifyArchive(deliverables, embedded, splitFiles, single) {
  if (single) return; // 单文件模式档案内嵌在 loader 里，组装时已经过编码，这里不重复
  const got = new Map();
  for (const o of [...embedded, ...deliverables]) {
    if (!/\.tpk$/.test(o.path)) continue;
    const inner = o.group === 'text' ? await gunzipU8(o.bytes) : o.bytes;
    for (const [p, b] of extractAll(inner)) got.set(p, b);
  }
  for (const f of splitFiles) {
    const b = got.get(f.path);
    if (!b || b.length !== f.bytes.length || b.some((v, i) => v !== f.bytes[i])) throw new Error('校验失败：档案里的 ' + f.path + ' 与原文件不一致');
  }
}

/** loader 渲染段（最小化后的字节） */
async function bootBytes(optimized, lazy) {
  const es = await esb();
  return enc.encode((await es.transform(renderBootJs(loaderTemplate, optimized, { lazy }), { minify: true, target: 'es2020', charset: 'utf8' })).code);
}

async function minifyLoader(tpl) {
  const es = await esb();
  const m = tpl.match(/<script>\n([\s\S]*?)<\/script>/);
  if (m) { const r = await es.transform(m[1], { minify: true, target: 'es2020', charset: 'utf8' }); tpl = tpl.replace(m[0], '<script>' + r.code + '</script>'); }
  return minifyHtml(tpl);
}

/** 档案卷 + loader 入口（与 CLI 同一套编排：首屏分卷 → 整体或增量 → 小首屏卷内嵌）。base 给定时按它做增量 */
async function assembleSite({ optimized, splitFiles, single, lazy, embedMax, costRatio }, base = null) {
  const r = await assembleArchive(splitFiles, { gzip: gzipU8, gunzip: gunzipU8, single, base, lazy, embedMax, costRatio });
  const outputs = [...r.outputs];
  // 入口：单页站点一个 index.html；多页站点每个 HTML 页一个极小入口 + 共享 tpk-loader.js
  // tpk-base.js 放哪些卷由装配决定（增量时照基准重写，内容不变就不重传）
  const loaderEntries = await renderEntries(loaderTemplate, optimized, r.groups, { minify: minifyLoader, baseFile: r.baseFile });
  outputs.unshift(...loaderEntries.map((e) => ({ path: e.path, bytes: enc.encode(e.text), group: 'loader' })));
  return { deliverables: single ? outputs.filter((o) => o.group === 'loader') : outputs, groups: r.groups, embedded: r.embedded, incremental: r.incremental, embedPlan: r.embedPlan };
}

export async function gunzipU8(u8) {
  return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

/**
 * 增量：按链上现有档案（onchain.fetchBase）重新组装。只有变化的文件进增量卷，旧卷原样保留。
 * @returns {{ mode: 'same'|'delta'|'full', reason?, stats?, outputs }} full 时 outputs 为整体打包结果
 */
export async function assembleIncremental(prepared, base) {
  if (prepared.single || !base) return { mode: 'full', reason: prepared.single ? '单文件模式不支持增量' : '链上没有可增量的档案', outputs: null };
  if (!prepared.lazyRuntime && base.groups.some((g) => g[1] & G_LAZY && !g[2])) {
    const splitFiles = [{ path: BOOT_PATH, bytes: await bootBytes(prepared.optimized, true) }, ...prepared.splitFiles.filter((f) => f.path !== BOOT_PATH)];
    prepared = { ...prepared, splitFiles, lazyRuntime: true };
  }
  const { deliverables, incremental: inc } = await assembleSite(prepared, base);
  if (inc.mode === 'full') return { ...inc, outputs: null };
  return { ...inc, outputs: deliverables };
}

