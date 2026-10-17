// L1 资产级优化管线：JS bundle+minify（esbuild）、CSS/HTML/JSON/SVG 压缩、图片（sharp，默认无损）。
// 原则：
//   1) 默认无损——任何优化产物若不小于原文件，保留原文件（"永不变大"）；
//   2) 有损操作（WebP/AVIF 转码）只在 preset=max 或显式参数下启用；
//   3) 语义不变——esbuild 仅作用于 JS/CSS；HTML 只做保守空白/注释压缩。

import fs from 'node:fs';
import path from 'node:path';
import { transform, build } from 'esbuild';
import { minifyHtml, minifySvg } from './text-min.mjs';

export { minifyHtml, minifySvg };

export const PRESETS = Object.freeze({
  fast: { jsMinify: true, jsBundle: true, css: true, html: true, json: true, svg: true, image: 'lossless' },
  balanced: { jsMinify: true, jsBundle: true, css: true, html: true, json: true, svg: true, image: 'lossless' },
  max: { jsMinify: true, jsBundle: true, css: true, html: true, json: true, svg: true, image: 'lossy', toWebpQuality: 82 },
});

let sharpMod = null;
async function getSharp() {
  if (sharpMod !== null) return sharpMod;
  try {
    const m = await import('sharp');
    sharpMod = typeof m === 'function' ? m : m.default; // CJS 互操作：命名空间不可直接调用
    if (typeof sharpMod !== 'function') sharpMod = false;
  } catch { sharpMod = false; }
  return sharpMod;
}

/**
 * 图片多候选取最小：原生重编码（png 无损档 / jpeg mozjpeg）与 WebP 各试一遍，谁小用谁。
 * 返回 { bytes, ext } 或 null（没有一个比原文件小）。高熵图片（噪点/照片）只有 WebP 能压时，
 * 旧行为（仅本地编码失败才试 WebP）会漏掉收益。
 */
async function bestImage(sharp, bytes, ext, imageMode, webpQuality) {
  const cands = [];
  const push = async (buf, e) => { if (buf && buf.length < bytes.length) cands.push({ bytes: new Uint8Array(buf), ext: e }); };
  try { await push(await sharp(bytes, { failOn: 'none' }).png({ compressionLevel: 9, effort: 10 }).toBuffer(), 'png'); } catch {}
  if (imageMode === 'lossy') {
    if (ext === 'jpg' || ext === 'jpeg') {
      try { await push(await sharp(bytes, { failOn: 'none' }).jpeg({ quality: 78, mozjpeg: true }).toBuffer(), 'jpg'); } catch {}
    }
    if (webpQuality) {
      try { await push(await sharp(bytes, { failOn: 'none' }).webp({ quality: webpQuality }).toBuffer(), 'webp'); } catch {}
    }
  }
  if (!cands.length) return null;
  return cands.reduce((a, b) => (b.bytes.length < a.bytes.length ? b : a));
}

const dec = new TextDecoder();
const enc = new TextEncoder();

/** 收集 HTML 里的模块脚本入口（相对该 HTML 的 src），esbuild 打包为单文件 */
function moduleEntriesOf(htmlPath, files) {
  const html = dec.decode(files.get(htmlPath));
  const dir = htmlPath.includes('/') ? htmlPath.slice(0, htmlPath.lastIndexOf('/') + 1) : '';
  const out = [];
  const re = /<script\b[^>]*type=["']module["'][^>]*\bsrc=["']([^"']+)["'][^>]*>/gi;
  let m;
  while ((m = re.exec(html))) {
    const src = m[1];
    if (/^(data:|blob:|https?:)/i.test(src)) continue;
    const p = path.posix.normalize(dir + src).replace(/^\.\//, '');
    if (files.has(p) && /\.m?js$/i.test(p)) out.push({ htmlPath, ref: p });
  }
  return out;
}

/**
 * 优化整站。files: Map<path, Uint8Array>（可变，原地更新）；rootDir 为磁盘根（esbuild 入口用）。
 * 返回 { files, stages, notes }。stages 供报告归因。
 */
export async function optimizeSite(files, { rootDir, preset = 'balanced', lossyImageAsWebp = false } = {}) {
  const P = PRESETS[preset] || PRESETS.balanced;
  const stages = [];
  const track = (name, before, after) => stages.push({ stage: name, filesIn: before.n, bytesIn: before.b, filesOut: after.n, bytesOut: after.b, saved: before.b - after.b });

  // —— 1) JS：每页模块入口 bundle 成单文件，其余 js 仅 minify ——
  if (P.jsBundle) {
    const htmls = [...files.keys()].filter((p) => /\.html?$/i.test(p));
    const entries = new Map(); // js path -> Set(html)
    for (const h of htmls) for (const e of moduleEntriesOf(h, files)) {
      if (!entries.has(e.ref)) entries.set(e.ref, new Set());
      entries.get(e.ref).add(e.htmlPath);
    }
    let inN = 0, inB = 0, outB = 0;
    for (const [js] of entries) {
      inN++; inB += files.get(js).length;
      try {
        const res = await build({
          entryPoints: [path.join(rootDir, js)],
          bundle: true, minify: P.jsMinify, write: false, format: 'esm',
          splitting: false, // 单入口 + 不分片 = 动态导入内联（esbuild 0.28 行为）
          legalComments: 'none', logLevel: 'silent',
          loader: { '.json': 'json' },
        });
        const bundled = new Uint8Array(res.outputFiles[0].contents);
        outB += bundled.length;
        files.set(js, bundled);
      } catch (e) {
        stages.push({ stage: 'js-bundle', error: `${js}: ${String(e.message || e).slice(0, 120)}` });
      }
    }
    // 入口之外的 js：transform 级 minify（bundle 会把依赖吸进入口，未引用的保持独立）
    for (const [p, b] of files) {
      if (/\.m?js$/i.test(p) && !entries.has(p) && P.jsMinify) {
        inN++; inB += b.length;
        const r = await transform(dec.decode(b), { minify: true, loader: 'js' });
        const out = enc.encode(r.code);
        if (out.length < b.length) { files.set(p, out); outB += out.length; } else outB += b.length;
      }
    }
    track('js', { n: inN, b: inB }, { n: inN, b: outB });
  }

  // —— 2) CSS / JSON / SVG / HTML ——
  const groups = { css: { n: 0, b: 0, ob: 0 }, json: { n: 0, b: 0, ob: 0 }, svg: { n: 0, b: 0, ob: 0 }, html: { n: 0, b: 0, ob: 0 } };
  for (const [p, b] of files) {
    const ext = p.slice(p.lastIndexOf('.') + 1).toLowerCase();
    const text = () => dec.decode(b);
    const setIfSmaller = (out) => { if (out && out.length < b.length) { groups[ext].ob += out.length; files.set(p, out); } else groups[ext].ob += b.length; };
    if (ext === 'css' && P.css) { groups.css.n++; groups.css.b += b.length; const r = await transform(text(), { minify: true, loader: 'css' }); setIfSmaller(enc.encode(r.code)); }
    else if (ext === 'json' && P.json) { groups.json.n++; groups.json.b += b.length; try { setIfSmaller(enc.encode(JSON.stringify(JSON.parse(text())))); } catch { groups.json.ob += b.length; } }
    else if (ext === 'svg' && P.svg) { groups.svg.n++; groups.svg.b += b.length; setIfSmaller(enc.encode(minifySvg(text()))); }
    else if (/^html?$/.test(ext) && P.html) { groups.html.n++; groups.html.b += b.length; setIfSmaller(enc.encode(minifyHtml(text()))); }
  }
  for (const [k, g] of Object.entries(groups)) if (g.n) track(k, { n: g.n, b: g.b }, { n: g.n, b: g.ob });

  // —— 3) 图片（默认无损 png；有损需显式）——
  if (P.image !== 'off') {
    const sharp = await getSharp();
    let n = 0, bin = 0, bout = 0;
    for (const [p, b] of files) {
      const ext = p.slice(p.lastIndexOf('.') + 1).toLowerCase();
      if (!/^(png|jpe?g)$/.test(ext)) continue;
      n++; bin += b.length;
      if (!sharp) { bout += b.length; continue; }
      // 多候选取最小；WebP 胜出且用户允许格式转换时改名并同步 HTML/CSS 引用
      const best = await bestImage(sharp, b, ext, P.image, lossyImageAsWebp ? P.toWebpQuality : null);
      if (!best) { bout += b.length; continue; }
      bout += best.bytes.length;
      const wantExt = best.ext === 'jpg' ? 'jpeg' : best.ext;
      const sameKind = best.ext === ext || (best.ext === 'jpg' && ext === 'jpeg');
      if (sameKind) {
        files.set(p, best.bytes);
      } else if (wantExt === 'webp' && lossyImageAsWebp) {
        const np = p.replace(/\.(png|jpe?g)$/i, '.webp');
        files.delete(p);
        files.set(np, best.bytes);
        for (const [q, qb] of files) {
          if (!/\.(html?|css)$/i.test(q)) continue;
          const t = dec.decode(qb);
          const re2 = new RegExp(p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
          const nt = t.replace(re2, np);
          if (nt !== t) files.set(q, enc.encode(nt));
        }
      } else {
        files.set(p, best.bytes);
      }
    }
    if (n) track('image', { n, b: bin }, { n, b: bout });
  }

  return { files, stages };
}
