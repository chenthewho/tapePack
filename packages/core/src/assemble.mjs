// 分组装配（零 Node 依赖，浏览器/Node 双端）：文本/存储分组、分卷、大文件分片、loader 渲染。
// 浏览器端（web）与 CLI/MCP（pack.mjs）共用，保证产物格式完全一致。

import { encodeTpk } from './tpk.mjs';

/** SiteRegistry 单文件硬上限：350 块 × 24,000B = 8.4MB */
export const MAX_CHAIN_FILE = 350 * 24_000;
export const SPLIT_SUFFIX = '.tpkpart'; // 大文件分片后缀：<name>.tpkpart0..N
export const BOOT_PATH = '.tpk-boot.js'; // loader 渲染段在档案内的路径（index.html 只留引导段）
// 存储卷索引（写在同一层的文本卷里）：{ v:1, vols: { "g1.tpk": [[path, size, sha256 前 128 位 hex], …] } }
// 增量更新据此判断存储卷里的文件是否变化，不必下载图片 / wasm 等大卷（见 incremental.mjs / onchain.fetchBase）
export const INDEX_PATH = '.tpk-index.json';
export async function shortSha(u8) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', u8));
  return Array.from(d.subarray(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}
const BOOT_RE = /<script type="tpk\/boot">\n([\s\S]*?)<\/script>\n?/;

/**
 * 大文件分片：超过阈值的文件拆成若干 <name>.tpkpartN（loader 解压后自动拼回）。
 * 平台单文件上限 8.4MB——esbuild.wasm 这类 12MB 资产必须分片才能上链。
 */
export function splitBigFiles(files, threshold = 7_800_000) {
  const out = [], splits = [];
  for (const f of files) {
    if (f.bytes.length <= threshold) { out.push(f); continue; }
    const n = Math.ceil(f.bytes.length / threshold);
    for (let i = 0; i < n; i++) {
      out.push({ path: f.path + SPLIT_SUFFIX + i, bytes: f.bytes.subarray(i * threshold, (i + 1) * threshold) });
    }
    splits.push({ path: f.path, bytes: f.bytes.length, parts: n });
  }
  return { files: out, splits };
}

/**
 * 分组 → 卷：文本组 gzip（可多卷）、存储组原样（可多卷）。
 * 每卷编码后必须 ≤ MAX_CHAIN_FILE；文本卷超限时把末尾文件挪到下一卷重编（gzip 体积无法精确预算）。
 * 卷名：文本 g0.tpk, g0b.tpk, g0c…；存储 g1.tpk, g1b…。有存储组时文本层首卷带存储卷索引
 * （INDEX_PATH；只有存储文件时文本层只含索引）。
 * @param {object[]} files 已分片、已优化的站点文件
 * @param {{ gzip?: (u8: Uint8Array) => Promise<Uint8Array>, textBudget?: number, storedBudget?: number, names?: { text: string, stored: string } }} [opts]
 *   names：卷名前缀（缺省 g0 / g1；增量卷用 d<N> / d<N>s，见 incremental.mjs）
 *   gzip 必须提供（Node：tpk.mjs 的 encodeTpkGzip；浏览器：CompressionStream 封装）
 */
export async function buildOutputs(files, opts = {}) {
  if (!opts.gzip) throw new Error('buildOutputs: opts.gzip required');
  const { text, stored } = splitGroups(files);
  const outputs = [], groups = [];

  const volName = (base, i) => (i === 0 ? `${base}.tpk` : `${base}${String.fromCharCode(97 + i)}.tpk`);
  const names = opts.names || { text: 'g0', stored: 'g1' };

  // 存储组先分卷（按原始字节贪心装箱，编码近似恒等，预算可靠），索引写进文本层首卷
  const storedVols = [];
  if (stored.length) {
    const budget = opts.storedBudget ?? 8_000_000;
    let vol = [], volBytes = 0;
    for (const f of stored) {
      if (vol.length && volBytes + f.bytes.length > budget) { storedVols.push(vol); vol = []; volBytes = 0; }
      vol.push(f); volBytes += f.bytes.length;
    }
    if (vol.length) storedVols.push(vol);
    const vols = {};
    for (let vi = 0; vi < storedVols.length; vi++) {
      vols[volName(names.stored, vi)] = await Promise.all(storedVols[vi].map(async (f) => [f.path, f.bytes.length, await shortSha(f.bytes)]));
    }
    var index = { path: INDEX_PATH, bytes: new TextEncoder().encode(JSON.stringify({ v: 1, vols })) };
  }

  // 文本组先行（构建顺序即产物顺序：g0 起；超限则把桶尾文件下沉到下一桶重编）
  if (text.length || index) {
    const budget = opts.textBudget ?? 9_000_000;
    let buckets = [[]], acc = 0;
    for (const f of text) {
      if (buckets[buckets.length - 1].length && acc + f.bytes.length > budget) { buckets.push([]); acc = 0; }
      buckets[buckets.length - 1].push(f); acc += f.bytes.length;
    }
    if (index) buckets[0].unshift(index); // 索引不计预算，固定在文本层首卷（只有存储文件时首卷只含索引）
    for (let bi = 0; bi < buckets.length; bi++) {
      let bucket = buckets[bi];
      let encoded = await opts.gzip(encodeTpk(bucket));
      while (encoded.length > MAX_CHAIN_FILE && bucket.length > 1) {
        const moved = bucket.pop();
        if (!buckets[bi + 1]) buckets[bi + 1] = [];
        buckets[bi + 1].unshift(moved);
        encoded = await opts.gzip(encodeTpk(bucket));
      }
      if (encoded.length > MAX_CHAIN_FILE) throw new Error(`文本卷超限且无法再分（单文件压缩后仍 > 8.4MB）`);
      buckets[bi] = bucket; // 可能已变小
      outputs.push({ path: volName(names.text, bi), bytes: encoded, group: 'text' });
      groups.push([volName(names.text, bi), 1]);
    }
  }

  // 存储卷（已在上面分好）：排在文本层之后
  for (let vi = 0; vi < storedVols.length; vi++) {
    const o = { path: volName(names.stored, vi), bytes: encodeTpk(storedVols[vi]), group: 'stored' };
    if (o.bytes.length > MAX_CHAIN_FILE) throw new Error(`存储卷超限 ${o.path}: ${o.bytes.length} > ${MAX_CHAIN_FILE}（单文件本身超限？）`);
    outputs.push(o);
    groups.push([o.path, 0]);
  }

  return { outputs, groups };
}
export const TEXT_EXT = new Set(['html', 'htm', 'css', 'js', 'mjs', 'json', 'svg', 'txt', 'xml', 'map', 'webmanifest', 'csv']);

/** 内层结构分组的产物描述；真正编码见 tpk.mjs 的 encodeTpk / encodeTpkGzip */
export function splitGroups(files) {
  const text = [], stored = [];
  for (const f of files) {
    const ext = f.path.slice(f.path.lastIndexOf('.') + 1).toLowerCase();
    (TEXT_EXT.has(ext) ? text : stored).push(f);
  }
  return { text, stored };
}

/**
 * 渲染 loader index.html。
 * @param {string} template loader-template.html 原文（Node 端 fs 读，web 端 ?raw 导入）
 * @param {object[]} files 站点文件（取 index.html 的 <title>）
 * @param {Array<[string, number]>} groups [[档案名, gzip?], ...]
 * @param {{ embed?: Uint8Array[], minify?: (code: string) => Promise<string>, title?: string }} [opts]
 */
export function renderLoaderHtml(template, files, groups, opts = {}) {
  let tpl = template;
  const idx = files.find((f) => /^(index\.html|index\.htm)$/i.test(f.path));
  const m = idx && new TextDecoder().decode(idx.bytes).match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = opts.title || (m ? m[1].trim().slice(0, 120) : '');
  tpl = tpl.replace('<title>...</title>', `<title>${title.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))}</title>`);

  let embed = 'null';
  if (opts.embed && groups.length) {
    const parts = groups.map(([name, gz], i) => JSON.stringify([name, gz, toBase64(opts.embed[i])]));
    embed = '[' + parts.join(',') + ']';
  }
  tpl = tpl.replace(BOOT_RE, ''); // 渲染段不进 index.html，见 renderBootJs
  tpl = tpl.replace(/__TPK_GROUPS__/g, JSON.stringify(groups.length ? groups : [['g0.tpk', 1]]));
  tpl = tpl.replace(/__TPK_EMBED__/g, embed);

  if (!opts.minify) return tpl;
  // 最小化：内联脚本过压缩器，HTML 骨架去过注释/空白
  return opts.minify(tpl);
}

export const LOADER_JS = 'tpk-loader.js'; // 多页站点共享的引导脚本

/**
 * 链上入口文件。单页站点：只有 index.html（内联引导段）。
 * 多页站点：内核对有扩展名的路径不走 fallback（SPEC §6），档案里的 page2.html 直接访问会 404，
 * 所以每个 HTML 页面在原路径放一个极小入口（~150B：本页标题 + TPK 路由提示 + 引用共享
 * tpk-loader.js），引导段只上链一份。
 * @param {{ pages?: boolean }} [opts] pages：强制多页/单页入口；缺省按 HTML 页数（>1 即多页）
 *   其余同 renderLoaderHtml
 * @returns {Promise<Array<{ path: string, text: string }>>}
 */
export async function renderEntries(template, files, groups, opts = {}) {
  const html = await renderLoaderHtml(template, files, groups, opts);
  const pages = files.filter((f) => /\.html?$/i.test(f.path)).map((f) => f.path);
  if (!(opts.pages ?? pages.length > 1)) return [{ path: 'index.html', text: html }];
  if (files.some((f) => f.path === LOADER_JS)) throw new Error(`站点自带 ${LOADER_JS}，与 TapePack 引导脚本重名`);
  const m = html.match(/<script>([\s\S]*?)<\/script>/);
  const td = new TextDecoder();
  const esc = (t) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const out = [{ path: LOADER_JS, text: m[1].trim() + '\n' }];
  for (const f of files) {
    if (!pages.includes(f.path)) continue;
    const root = '../'.repeat(f.path.split('/').length - 1);
    const t = td.decode(f.bytes).match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const tag = '<script>var TPK=' + JSON.stringify([f.path, root]) + '</script><script src="' + root + LOADER_JS + '"></script>';
    out.push({ path: f.path, text: html.replace(m[0], () => tag).replace(/<title>[\s\S]*?<\/title>/, () => '<title>' + esc(t ? t[1].trim().slice(0, 120) : '') + '</title>') });
  }
  return out;
}

/**
 * loader 渲染段（.tpk-boot.js）：从模板摘出，按需剥离可选段。调用方最小化后作为
 * { path: BOOT_PATH } 文件加入档案（文本组，享受 gzip），再 buildOutputs。
 * 可选段（缺省按站点内容自动判断，漏判会坏站，所以判定从宽）：
 *   worker  —— Worker 拦截（站点脚本出现 Worker( 或 import.meta.url）
 *   modules —— ES 模块图：相对 import 改写 + import map + import.meta（站点有 ES 模块语法）
 *   runtime —— 运行时资源地址映射 setAttribute/属性/XHR（站点有任何脚本）
 * @param {{ worker?: boolean, modules?: boolean, runtime?: boolean }} [opts] 强制保留/剥离
 */
export function renderBootJs(template, files, opts = {}) {
  const m = template.match(BOOT_RE);
  if (!m) throw new Error('loader template missing tpk/boot section');
  const keep = {
    WORKER: opts.worker ?? usesWorker(files),
    MOD: opts.modules ?? usesModules(files),
    RT: opts.runtime ?? usesScripts(files),
  };
  let js = m[1];
  for (const [tag, on] of Object.entries(keep)) {
    js = on
      ? js.replace(new RegExp(`/\\*(TPK_${tag}\\{|\\}TPK_${tag})\\*/`, 'g'), '')
      : js.replace(new RegExp(`/\\*TPK_${tag}\\{\\*/[\\s\\S]*?/\\*\\}TPK_${tag}\\*/`, 'g'), '');
  }
  return js;
}

const SCRIPT_FILE = /\.(m?js)$/i;
const HTML_FILE = /\.html?$/i;
/** 站点是否用 ES 模块（.mjs、<script type=module>、import/export 语法、import.meta） */
export function usesModules(files) {
  const td = new TextDecoder();
  return files.some((f) => {
    if (/\.mjs$/i.test(f.path)) return true;
    if (HTML_FILE.test(f.path)) return /<script\b[^>]*type\s*=\s*["']?module/i.test(td.decode(f.bytes));
    if (!SCRIPT_FILE.test(f.path)) return false;
    return /\bimport\s*[({"'`*\w]|\bexport\s*[{*\w]|\bimport\.meta\b/.test(td.decode(f.bytes));
  });
}
/** 站点是否有任何脚本（JS 文件或 HTML 内联 / 外链 <script>） */
export function usesScripts(files) {
  const td = new TextDecoder();
  return files.some((f) => SCRIPT_FILE.test(f.path) || (HTML_FILE.test(f.path) && /<script\b/i.test(td.decode(f.bytes))));
}

/** 站点脚本是否用到 Worker 或 import.meta.url（loader 需对应垫片） */
export function usesWorker(files) {
  const td = new TextDecoder();
  return files.some((f) => /\.(m?js|html?)$/i.test(f.path) && /\bimport\.meta\.url\b|\bWorker\s*\(/.test(td.decode(f.bytes)));
}

function toBase64(u8) {
  if (typeof Buffer !== 'undefined') return Buffer.from(u8).toString('base64');
  let s = '';
  for (const b of u8) s += String.fromCharCode(b);
  return btoa(s);
}
