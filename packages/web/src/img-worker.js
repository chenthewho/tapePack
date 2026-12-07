// 图片编码 Worker：只做编码，wasm 由主线程下载、编译后发过来（原因见 images.js）。
// PNG 用 oxipng 单线程版（多线程版要 SharedArrayBuffer，TapeKit 沙箱里没有）；JPEG 用 mozjpeg 解码再编码；
// WebP 用 libwebp 解码再无损编码（直接用 codec 胶水：@jsquash/webp/encode.js 会按 SIMD 动态 import 另一份胶水，
// 而 wasm 是主线程编译好传来的非 SIMD 版，经典 Worker 里也不能动态 import）。
import { initSync as initOxipng, optimise } from '@jsquash/oxipng/codec/pkg/squoosh_oxipng.js';
import decodeJpeg, { init as initJpegDec } from '@jsquash/jpeg/decode.js';
import encodeJpeg, { init as initJpegEnc } from '@jsquash/jpeg/encode.js';
import webpDecFactory from '@jsquash/webp/codec/dec/webp_dec.js';
import webpEncFactory from '@jsquash/webp/codec/enc/webp_enc.js';
import { initEmscriptenModule } from '@jsquash/webp/utils.js';

// libwebp WebPConfig（同 @jsquash/webp encode.js 的默认值）；无损：method 6 + quality 80 ≈ sharp 的 lossless + effort 6
const WEBP_LOSSLESS = {
  quality: 80, target_size: 0, target_PSNR: 0, method: 6, sns_strength: 50, filter_strength: 60, filter_sharpness: 0,
  filter_type: 1, partitions: 0, segments: 4, pass: 1, show_compressed: 0, preprocessing: 0, autofilter: 0,
  partition_limit: 0, alpha_compression: 1, alpha_filtering: 1, alpha_quality: 100, lossless: 1, exact: 0,
  image_hint: 0, emulate_jpeg_size: 0, thread_level: 0, low_memory: 0, near_lossless: 100, use_delta_palette: 0, use_sharp_yuv: 0,
};
let webpDec = null, webpEnc = null;

self.onmessage = async ({ data: m }) => {
  if (m.t === 'init') {
    if (m.oxipng) initOxipng(m.oxipng);
    // 传 locateFile：Emscripten 胶水否则会 new URL('mozjpeg_*.wasm', import.meta.url)，而 blob 地址不能当基准 → Invalid URL。
    // wasm 模块已经给了（instantiateWasm），这个地址不会真的去下载
    const opts = { locateFile: (f) => f };
    if (m.jpegDec) initJpegDec(m.jpegDec, opts);
    if (m.jpegEnc) initJpegEnc(m.jpegEnc, opts);
    if (m.webpDec) webpDec = initEmscriptenModule(webpDecFactory, m.webpDec, opts);
    if (m.webpEnc) webpEnc = initEmscriptenModule(webpEncFactory, m.webpEnc, opts);
    return;
  }
  try {
    let out;
    if (m.t === 'png') out = optimise(m.bytes, m.level, false, false); // 不改透明像素的颜色：像素逐个不变
    else if (m.t === 'jpeg') out = new Uint8Array(await encodeJpeg(await decodeJpeg(m.bytes), { quality: m.quality }));
    else if (m.t === 'webp') {
      // 无损：可见像素逐个不变；完全透明像素底下的颜色值被清掉（看不见，同 CLI）
      const img = (await webpDec).decode(m.bytes);
      if (!img) throw new Error('webp decode');
      const r = (await webpEnc).encode(img.data, img.width, img.height, WEBP_LOSSLESS);
      if (!r) throw new Error('webp encode');
      out = new Uint8Array(r);
    }
    self.postMessage({ id: m.id, bytes: out }, [out.buffer]);
  } catch (e) {
    self.postMessage({ id: m.id, error: String((e && e.message) || e) });
  }
};
