// L1 资产级优化管线：JS bundle+minify（esbuild）、CSS/HTML/JSON/SVG 压缩、图片（sharp，默认无损）。
// 原则：
//   1) 默认无损——任何优化产物若不小于原文件，保留原文件（"永不变大"）；
//   2) 有损操作（WebP/AVIF 转码）只在 preset=max 或显式参数下启用；
//   3) 语义不变——esbuild 仅作用于 JS/CSS；HTML 只做保守空白/注释压缩。

import fs from 'node:fs';
import path from 'node:path';
import { transform, build } from 'esbuild';

export const PRESETS = Object.freeze({
  fast: { jsMinify: true, jsBundle: true, css: true, html: true, json: true, svg: true, image: 'lossless' },
  balanced: { jsMinify: true, jsBundle: true, css: true, html: true, json: true, svg: true, image: 'lossless' },
  max: { jsMinify: true, jsBundle: true, css: true, html: true, json: true, svg: true, image: 'lossy', toWebpQuality: 82 },
});

let sharpMod = null;
async function getSharp() {
  if (sharpMod !== null) return sharpMod;
  try { sharpMod = await import('sharp'); } catch { sharpMod = false; }
  return sharpMod;
}

/** 保守 HTML 压缩：保护 script/style/pre/textarea 内容，去注释、压标签间空白 */
export function minifyHtml(text) {
  const keep = [];
  let out = text.replace(/<(script|style|pre|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, (m) => {
    keep.push(m);
    return `\u0000${keep.length - 1}\u0000`;
  });
  out = out
    .replace(/<!--(?!\[if)[\s\S]*?-->/g, '')
    .replace(/>\s+</g, '><')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n\s*\n/g, '\n');
  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[Number(i)]);
}

/** SVG 压缩：去注释/元数据声明，压标签间空白（路径数据内部空白不动） */
export function minifySvg(text) {
  return text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/>\s+</g, '><')
    .replace(/\s{2,}/g, ' ');
}

async function optimizeImage(bytes, ext, imageMode, toWebpQuality) {
  if (imageMode === 'off') return null;
  const sharp = await getSharp();
  if (!sharp) return null;
  const never = (x) => (x && x.length < bytes.length ? x : null);
  try {
    if (ext === 'png') {
      // 无损：sharp png 压缩等级拉满（compressionLevel 9 + effort），可选调色板仅在变小时采用
      const out = await sharp(bytes, { failOn: 'none' }).png({ compressionLevel: 9, effort: 10 }).toBuffer();
      return never(new Uint8Array(out));
    }
    if (ext === 'jpg' || ext === 'jpeg') {
      if (imageMode !== 'lossy') return null; // jpeg 无损只剩原样；去元数据需重编码（有损），默认不动
      const out = await sharp(bytes, { failOn: 'none' }).jpeg({ quality: 78, mozjpeg: true }).toBuffer();
      return never(new Uint8Array(out));
    }
    if ((ext === 'png' || ext === 'jpg' || ext === 'jpeg') && imageMode === 'lossy' && toWebpQuality) {
      const out = await sharp(bytes, { failOn: 'none' }).webp({ quality: toWebpQuality }).toBuffer();
      return never(new Uint8Array(out)); // 交给调用方决定是否接受格式转换（见 pack 的 lossyImageAsWebp）
    }
  } catch { return null; }
  return null;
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
    let n = 0, bin = 0, bout = 0;
    for (const [p, b] of files) {
      const ext = p.slice(p.lastIndexOf('.') + 1).toLowerCase();
      if (!/^(png|jpe?g)$/.test(ext)) continue;
      n++; bin += b.length;
      let out = await optimizeImage(b, ext, P.image, P.toWebpQuality);
      if (!out && P.image === 'lossy' && P.toWebpQuality && lossyImageAsWebp) {
        const sharp = await getSharp();
        if (sharp) {
          try {
            const w = await sharp(b, { failOn: 'none' }).webp({ quality: P.toWebpQuality }).toBuffer();
            if (w.length < b.length) {
              out = new Uint8Array(w);
              files.delete(p);
              files.set(p.replace(/\.(png|jpe?g)$/i, '.webp'), out);
              // HTML/CSS 引用同步改名
              for (const [q, qb] of files) {
                if (!/\.(html?|css)$/i.test(q)) continue;
                const t = dec.decode(qb);
                const re2 = new RegExp(p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
                const nt = t.replace(re2, (s) => s.replace(/\.(png|jpe?g)$/i, '.webp'));
                if (nt !== t) files.set(q, enc.encode(nt));
              }
            }
          } catch {}
        }
      } else if (out) files.set(p, out);
      bout += out ? out.length : b.length;
    }
    if (n) track('image', { n, b: bin }, { n, b: bout });
  }

  return { files, stages };
}
