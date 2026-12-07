// 浏览器端图片优化：与 CLI（core/optimize.mjs，sharp）同一口径——默认无损、逐张取更小的、永不变大。
//   PNG：oxipng 无损重压（level 2；实测截图 / 图标省 25%～27%，比 level 3 快数倍、结果相同）
//   JPEG：只在用户勾选「有损」时用 mozjpeg 重新编码（质量 78，同 CLI 的 max 档）；
//         带拍摄方向或广色域配置文件的跳过（重新编码会丢，照片会转向 / 偏色，见 core/jpeg-meta.mjs）
//   WebP：原图是无损编码的做无损重编码（libwebp method 6，同 CLI）；动图、带 ICC / EXIF 的跳过（编码器会丢，见 core/webp-meta.mjs）。
//         有损 WebP 重编码只在 CLI 的 max 档
// 不改文件名和格式，站点里的引用不用动。
//
// 编码放在 Worker 里，大图也不卡页面。wasm 和 Worker 脚本都由主线程 fetch：站点上链后它们在 TapePack 档案里，
// 只有主线程的 fetch 经 loader 从档案应答（同 pipeline.js esb() 的原因）。Worker 用 blob 地址启动——
// firstscreen.mjs 认得 new Worker(URL.createObjectURL(…))，不会因此关掉首屏分卷。必须是经典 Worker（见 vite.config.js）。
// 编码器只在站点里有图片时才下载（gzip 后约 200 KB）；任何一步失败都只是跳过图片，不影响压缩。
import oxipngWasm from '@jsquash/oxipng/codec/pkg/squoosh_oxipng_bg.wasm?url';
import jpegDecWasm from '@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm?url';
import jpegEncWasm from '@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm?url';
import webpDecWasm from '@jsquash/webp/codec/dec/webp_dec.wasm?url';
import webpEncWasm from '@jsquash/webp/codec/enc/webp_enc.wasm?url';
import workerUrl from './img-worker.js?worker&url';
import { jpegKeepsMeta } from '@tapepack/core/src/jpeg-meta.mjs';
import { webpInfo } from '@tapepack/core/src/webp-meta.mjs';

const PNG_LEVEL = 2, JPEG_QUALITY = 78;
const MAX_BYTES = 16 * 1024 * 1024; // 超大图编码太慢、wasm 内存也吃紧：原样保留

const extOf = (p) => p.slice(p.lastIndexOf('.') + 1).toLowerCase();

async function compile(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('图片编码器加载失败（HTTP ' + r.status + '）');
  return WebAssembly.compile(await r.arrayBuffer());
}

/** 网页版能无损重编码的 WebP：null = 可以；否则返回跳过原因 */
export function webpSkipReason(b) {
  const i = webpInfo(b);
  if (!i) return 'not-webp';
  if (i.animated) return 'animated';
  if (!i.lossless) return 'lossy-source';
  if (i.icc) return 'icc';
  if (i.exif) return 'exif';
  return null;
}

async function startWorker({ png = true, jpeg = false, webp = false } = {}) {
  const [oxipng, jpegDec, jpegEnc, webpDec, webpEnc, w] = await Promise.all([
    png ? compile(oxipngWasm) : null, jpeg ? compile(jpegDecWasm) : null, jpeg ? compile(jpegEncWasm) : null,
    webp ? compile(webpDecWasm) : null, webp ? compile(webpEncWasm) : null,
    import.meta.env.DEV
      ? new Worker(workerUrl, { type: 'module' }) // 开发服务器上 Worker 脚本带 import，blob 地址解析不了
      : fetch(workerUrl).then((r) => { if (!r.ok) throw new Error('图片编码器加载失败（HTTP ' + r.status + '）'); return r.text(); })
        .then((code) => new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })))),
  ]);
  w.postMessage({ t: 'init', oxipng, jpegDec, jpegEnc, webpDec, webpEnc });
  let seq = 0, dead = '';
  const waiting = new Map();
  w.onmessage = ({ data }) => { const f = waiting.get(data.id); if (f) { waiting.delete(data.id); f(data); } };
  // Worker 整个崩掉（如 wasm 内存不够）：在等的和之后的都按出错返回，图片原样保留
  w.onerror = (e) => { dead = e.message || 'worker error'; for (const f of waiting.values()) f({ error: dead }); waiting.clear(); };
  return {
    run: (msg) => new Promise((res) => {
      if (dead) return res({ error: dead });
      const id = ++seq; waiting.set(id, res);
      const bytes = msg.bytes.slice(); // 传给 Worker 的是副本：原数组还在 map 里
      w.postMessage({ ...msg, id, bytes }, [bytes.buffer]);
    }),
    stop: () => w.terminate(),
  };
}

/**
 * 原地优化 map 里的图片（只替换变小的）。
 * @param {Map<string, Uint8Array>} map
 * @param {{ lossy?: boolean, onProgress?: (p: { done: number, total: number, bytes: number }) => void }} [opts]
 * @returns {Promise<{ count: number, improved: number, bytesIn: number, bytesOut: number, skipped: { path: string, why: string }[], error?: string }>}
 */
export async function optimizeImages(map, { lossy = false, onProgress = () => {} } = {}) {
  const res = { count: 0, improved: 0, bytesIn: 0, bytesOut: 0, skipped: [] };
  const jobs = [];
  for (const [p, b] of map) {
    const ext = extOf(p);
    if (ext !== 'png' && ext !== 'webp' && !(lossy && (ext === 'jpg' || ext === 'jpeg'))) continue;
    if (b.length > MAX_BYTES) { res.skipped.push({ path: p, why: 'too-big' }); continue; }
    const why = ext === 'png' ? null : ext === 'webp' ? webpSkipReason(b) : jpegKeepsMeta(b);
    if (why) { res.skipped.push({ path: p, why }); continue; }
    jobs.push({ p, t: ext === 'png' ? 'png' : ext === 'webp' ? 'webp' : 'jpeg' });
  }
  if (!jobs.length) return res;
  let w;
  try { w = await startWorker({ png: jobs.some((j) => j.t === 'png'), jpeg: jobs.some((j) => j.t === 'jpeg'), webp: jobs.some((j) => j.t === 'webp') }); }
  catch (e) { return { ...res, error: String(e.message || e) }; }
  try {
    for (const [k, j] of jobs.entries()) {
      const b = map.get(j.p);
      const r = await w.run({ t: j.t, bytes: b, level: PNG_LEVEL, quality: JPEG_QUALITY });
      res.count++; res.bytesIn += b.length;
      if (r.bytes && r.bytes.length < b.length) { map.set(j.p, r.bytes); res.improved++; res.bytesOut += r.bytes.length; }
      else { res.bytesOut += b.length; if (r.error) res.skipped.push({ path: j.p, why: 'error' }); }
      onProgress({ done: k + 1, total: jobs.length, bytes: res.bytesIn - res.bytesOut });
    }
  } finally { w.stop(); }
  return res;
}

/** 有损效果预览用哪张：站点里能处理（没有拍摄方向 / 广色域信息、不超大）的最大一张 JPEG；没有则 null */
export function pickJpegForPreview(files) {
  let best = null;
  for (const f of files) {
    if (!/\.jpe?g$/i.test(f.path) || f.bytes.length > MAX_BYTES || jpegKeepsMeta(f.bytes)) continue;
    if (!best || f.bytes.length > best.bytes.length) best = f;
  }
  return best;
}

/** 按打包时同样的参数（mozjpeg 质量 78）重编码一张 JPEG，给用户看有损效果 */
export async function previewJpeg(bytes) {
  const w = await startWorker({ png: false, jpeg: true });
  try {
    const r = await w.run({ t: 'jpeg', bytes, quality: JPEG_QUALITY });
    if (!r.bytes) throw new Error(r.error || '编码失败');
    return r.bytes;
  } finally { w.stop(); }
}
