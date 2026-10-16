// tapePack 打包器：静态站点目录 → 上链产物（loader index.html + .tpk 档案组）+ 报告。
// Phase 0 范围：分组、合并、gzip；资产级优化（minify/图片/字体）在 Phase 1 接入。

import fs from 'node:fs';
import path from 'node:path';
import { encodeTpk, encodeTpkGzip } from './tpk.mjs';
import { estimateGasForFiles } from './estimate.mjs';

/** gzip 压缩收益明显、进文本组的扩展名；其余进存储组 */
const TEXT_EXT = new Set(['html', 'htm', 'css', 'js', 'mjs', 'json', 'svg', 'txt', 'xml', 'map', 'webmanifest', 'csv']);

export function readSite(dir, { maxFiles = 5000, maxBytes = 64 * 1024 * 1024 } = {}) {
  const out = [];
  const walk = (rel) => {
    const abs = path.join(dir, rel);
    for (const name of fs.readdirSync(abs).sort()) {
      if (name.startsWith('.') || name === 'node_modules' || name === '__MACOSX') continue;
      const r = rel ? `${rel}/${name}` : name;
      const st = fs.statSync(path.join(dir, r));
      if (st.isDirectory()) walk(r);
      else out.push({ path: r, bytes: new Uint8Array(fs.readFileSync(path.join(dir, r))) });
    }
  };
  walk('');
  if (out.length === 0) throw new Error(`empty site: ${dir}`);
  if (out.length > maxFiles) throw new Error(`too many files: ${out.length} > ${maxFiles}`);
  const total = out.reduce((s, f) => s + f.bytes.length, 0);
  if (total > maxBytes) throw new Error(`site too large: ${total} > ${maxBytes}`);
  if (!out.some((f) => /^(index\.html|index\.htm)$/i.test(f.path))) {
    throw new Error('site must have index.html at root');
  }
  return out;
}

/** 输入是否是 tapePack 产物（含 loader 与 .tpk）——避免二次打包 */
export function isTapePackOutput(files) {
  const names = new Set(files.map((f) => f.path));
  return [...names].some((n) => n.endsWith('.tpk')) && names.has('index.html');
}

/**
 * 打包。
 * @param {string} siteDir 源站点目录
 * @param {string} outDir 产物目录（覆写）
 * @param {{ gzipLevel?: number, singleGroup?: boolean }} [opts]
 */
export function pack(siteDir, outDir, opts = {}) {
  if (fs.existsSync(outDir)) fs.rmSync(outDir, { recursive: true });
  fs.mkdirSync(outDir, { recursive: true });

  const files = readSite(siteDir);
  if (isTapepackGuard(files)) throw new Error('input looks like a tapePack output already');

  const text = [], stored = [];
  for (const f of files) {
    const ext = f.path.slice(f.path.lastIndexOf('.') + 1).toLowerCase();
    (TEXT_EXT.has(ext) ? text : stored).push(f);
  }

  const outputs = []; // { path, bytes, contentType, group }
  const groups = [];
  if (text.length) {
    const bytes = encodeTpkGzip(text, { level: opts.gzipLevel ?? 9 });
    outputs.push({ path: 'g0.tpk', bytes, contentType: 'application/octet-stream', group: 'text' });
    groups.push(['g0.tpk', 1]);
  }
  if (stored.length && !opts.singleGroup) {
    const bytes = encodeTpk(stored);
    outputs.push({ path: 'g1.tpk', bytes, contentType: 'application/octet-stream', group: 'stored' });
    groups.push(['g1.tpk', 0]);
  } else if (stored.length && opts.singleGroup && !text.length) {
    const bytes = encodeTpk(stored);
    outputs.push({ path: 'g0.tpk', bytes, contentType: 'application/octet-stream', group: 'stored' });
    groups.push(['g0.tpk', 0]);
  }
  // singleGroup 且两组都有：stored 并入 g0 文本组（牺牲一点体积换最少文件数；仅显式要求时）

  const loaderHtml = renderLoader(files, groups, opts);
  outputs.unshift({ path: 'index.html', bytes: new Uint8Array(Buffer.from(loaderHtml, 'utf8')), contentType: 'text/html; charset=utf-8', group: 'loader' });

  for (const o of outputs) fs.writeFileSync(path.join(outDir, o.path), o.bytes);

  const report = buildReport(files, outputs, opts);
  fs.writeFileSync(path.join(outDir, 'tpack-report.json'), JSON.stringify(report, null, 2));
  fs.writeFileSync(path.join(outDir, 'tpack-manifest.json'), JSON.stringify({
    format: 'tapepack/0',
    entry: 'index.html',
    groups: groups.map(([p, gz]) => ({ path: p, gzip: !!gz })),
    files: [...text, ...stored].map((f) => f.path),
  }, null, 2));
  return { outputs, report };
}

function isTapepackGuard(files) {
  return isTapePackOutput(files);
}

/** 生成 loader index.html：注入档案组配置与站点标题 */
export function renderLoader(files, groups, opts = {}) {
  const tplPath = new URL('./loader-template.html', import.meta.url);
  let tpl = fs.readFileSync(tplPath, 'utf8');
  const idx = files.find((f) => /^(index\.html|index\.htm)$/i.test(f.path));
  const m = idx && new TextDecoder().decode(idx.bytes).match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = opts.title || (m ? m[1].trim().slice(0, 120) : '');
  tpl = tpl.replace('<title>...</title>', `<title>${title.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))}</title>`);
  tpl = tpl.replace(/__TPK_GROUPS__/g, JSON.stringify(groups.length ? groups : [['g0.tpk', 1]]));
  return tpl;
}

function buildReport(inputFiles, outputs, opts) {
  const before = inputFiles.reduce((s, f) => s + f.bytes.length, 0);
  const after = outputs.reduce((s, o) => s + o.bytes.length, 0);
  const textBefore = inputFiles.filter((f) => outputs.some((o) => o.group === 'text')).length; // 仅计数用
  const naive = estimateGasForFiles(inputFiles.map((f) => ({ path: f.path, bytes: f.bytes })));
  const packed = estimateGasForFiles(outputs.map((o) => ({ path: o.path, bytes: o.bytes })));
  return {
    tool: 'tapepack', version: '0.0.1-spike',
    input: { files: inputFiles.length, bytes: before },
    output: {
      files: outputs.length, bytes: after,
      ratio: +(after / before).toFixed(4),
      savedPct: Math.round((1 - after / before) * 1000) / 10,
      filesList: outputs.map((o) => ({ path: o.path, bytes: o.bytes.length, group: o.group })),
    },
    textGroupFiles: textBefore,
    gasEstimate: { naive, packed, savedPct: Math.round((1 - packed.gasTotal / naive.gasTotal) * 1000) / 10 },
  };
}
