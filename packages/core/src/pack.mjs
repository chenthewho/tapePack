// tapePack 打包器：静态站点目录 → 上链产物（loader index.html + .tpk 档案组）+ 报告。
// 流程：读取 → L1 资产优化（optimize.mjs，永不变大）→ 分组 → gzip/stored → loader 生成。

import fs from 'node:fs';
import path from 'node:path';
import { transform } from 'esbuild';
import { encodeTpk, encodeTpkGzip } from './tpk.mjs';
import { estimateGasForFiles } from './estimate.mjs';
import { optimizeSite, minifyHtml, PRESETS } from './optimize.mjs';

/** gzip 压缩收益明显、进文本组的扩展名；其余进存储组 */
const TEXT_EXT = new Set(['html', 'htm', 'css', 'js', 'mjs', 'json', 'svg', 'txt', 'xml', 'map', 'webmanifest', 'csv']);

export function readSite(dir, { maxFiles = 5000, maxBytes = 64 * 1024 * 1024 } = {}) {
  const out = [];
  const walk = (rel) => {
    for (const name of fs.readdirSync(path.join(dir, rel)).sort()) {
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
 * @param {{ preset?: 'fast'|'balanced'|'max', single?: boolean, gzipLevel?: number,
 *           minifyLoader?: boolean, lossyImageAsWebp?: boolean, title?: string }} [opts]
 */
export async function pack(siteDir, outDir, opts = {}) {
  if (fs.existsSync(outDir)) fs.rmSync(outDir, { recursive: true });
  fs.mkdirSync(outDir, { recursive: true });

  const rawFiles = readSite(siteDir);
  if (isTapePackOutput(rawFiles)) throw new Error('input looks like a tapePack output already');

  // —— L1 优化（异步，原地更新）——
  const map = new Map(rawFiles.map((f) => [f.path, f.bytes]));
  const { stages, notes } = await optimizeSite(map, {
    rootDir: siteDir, preset: opts.preset ?? 'balanced', lossyImageAsWebp: !!opts.lossyImageAsWebp,
  });
  const files = [...map.entries()].map(([p, bytes]) => ({ path: p, bytes }));

  const text = [], stored = [];
  for (const f of files) {
    const ext = f.path.slice(f.path.lastIndexOf('.') + 1).toLowerCase();
    (TEXT_EXT.has(ext) ? text : stored).push(f);
  }

  const outputs = [];
  const groups = [];
  const groupBytes = [];
  if (text.length) {
    const bytes = encodeTpkGzip(text, { level: opts.gzipLevel ?? 9 });
    outputs.push({ path: 'g0.tpk', bytes, contentType: 'application/octet-stream', group: 'text' });
    groups.push(['g0.tpk', 1]); groupBytes.push(bytes);
  }
  if (stored.length) {
    const bytes = encodeTpk(stored);
    const name = text.length ? 'g1.tpk' : 'g0.tpk';
    outputs.push({ path: name, bytes, contentType: 'application/octet-stream', group: 'stored' });
    groups.push([name, 0]); groupBytes.push(bytes);
  }

  const loaderHtml = await renderLoader(files, groups, { ...opts, embed: opts.single ? groupBytes : null });
  outputs.unshift({ path: 'index.html', bytes: new Uint8Array(Buffer.from(loaderHtml, 'utf8')), contentType: 'text/html; charset=utf-8', group: 'loader' });

  // single 模式：档案已内嵌进 loader，不再作为独立文件产出（部署只需一个 index.html）
  const deliverables = opts.single ? outputs.filter((o) => o.group === 'loader') : outputs;
  for (const o of deliverables) fs.writeFileSync(path.join(outDir, o.path), o.bytes);

  const report = buildReport(rawFiles, files, deliverables, stages, notes, opts);
  fs.writeFileSync(path.join(outDir, 'tpack-report.json'), JSON.stringify(report, null, 2));
  fs.writeFileSync(path.join(outDir, 'tpack-manifest.json'), JSON.stringify({
    format: 'tapepack/0',
    entry: 'index.html',
    single: !!opts.single,
    groups: groups.map(([p, gz]) => ({ path: p, gzip: !!gz })),
    files: files.map((f) => f.path),
  }, null, 2));
  return { outputs, report };
}

/** 生成 loader index.html：注入档案组配置与站点标题；默认输出最小化版本 */
export async function renderLoader(files, groups, opts = {}) {
  let tpl = fs.readFileSync(new URL('./loader-template.html', import.meta.url), 'utf8');
  const idx = files.find((f) => /^(index\.html|index\.htm)$/i.test(f.path));
  const m = idx && new TextDecoder().decode(idx.bytes).match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = opts.title || (m ? m[1].trim().slice(0, 120) : '');
  tpl = tpl.replace('<title>...</title>', `<title>${title.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))}</title>`);

  // 内嵌模式（--single）：base64 档案直接进 HTML，无 fetch 依赖
  let embed = 'null';
  if (opts.embed && groups.length) {
    const parts = groups.map(([name, gz], i) => JSON.stringify([name, gz, Buffer.from(opts.embed[i]).toString('base64')]));
    embed = '[' + parts.join(',') + ']';
  }
  tpl = tpl.replace(/__TPK_GROUPS__/g, JSON.stringify(groups.length ? groups : [['g0.tpk', 1]]));
  tpl = tpl.replace(/__TPK_EMBED__/g, embed);

  if (opts.minifyLoader === false) return tpl;
  // 最小化：内联脚本过 esbuild，HTML 骨架去过注释/空白
  const scriptMatch = tpl.match(/<script>\n([\s\S]*?)<\/script>/);
  if (scriptMatch) {
    const min = await transform(scriptMatch[1], { minify: true, target: 'es2020' });
    tpl = tpl.replace(scriptMatch[0], '<script>' + min.code + '</script>');
  }
  return minifyHtml(tpl).replace(/<!doctype html>/i, '<!doctype html>');
}

function buildReport(rawFiles, optimizedFiles, outputs, stages, notes, opts) {
  const before = rawFiles.reduce((s, f) => s + f.bytes.length, 0);
  const afterOpt = optimizedFiles.reduce((s, f) => s + f.bytes.length, 0);
  const after = outputs.reduce((s, o) => s + o.bytes.length, 0);
  const naive = estimateGasForFiles(rawFiles.map((f) => ({ path: f.path, bytes: f.bytes })));
  const packed = estimateGasForFiles(outputs.map((o) => ({ path: o.path, bytes: o.bytes })));
  return {
    tool: 'tapepack', version: '0.1.0',
    preset: opts.preset ?? 'balanced', single: !!opts.single,
    input: { files: rawFiles.length, bytes: before },
    afterOptimize: { files: optimizedFiles.length, bytes: afterOpt },
    stages,
    notes: notes || undefined,
    output: {
      files: outputs.length, bytes: after,
      ratio: +(after / before).toFixed(4),
      savedPct: Math.round((1 - after / before) * 1000) / 10,
      filesList: outputs.map((o) => ({ path: o.path, bytes: o.bytes.length, group: o.group })),
      loaderBytes: outputs.find((o) => o.group === 'loader')?.bytes.length ?? 0,
    },
    gasEstimate: { naive, packed, savedPct: Math.round((1 - Number(packed.gasTotal) / Number(naive.gasTotal)) * 1000) / 10 },
  };
}
