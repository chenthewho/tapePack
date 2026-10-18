// 图片编码 Worker：只做编码，wasm 由主线程下载、编译后发过来（原因见 images.js）。
// PNG 用 oxipng 单线程版（多线程版要 SharedArrayBuffer，TapeKit 沙箱里没有）；JPEG 用 mozjpeg 解码再编码。
import { initSync as initOxipng, optimise } from '@jsquash/oxipng/codec/pkg/squoosh_oxipng.js';
import decodeJpeg, { init as initJpegDec } from '@jsquash/jpeg/decode.js';
import encodeJpeg, { init as initJpegEnc } from '@jsquash/jpeg/encode.js';

self.onmessage = async ({ data: m }) => {
  if (m.t === 'init') {
    if (m.oxipng) initOxipng(m.oxipng);
    // 传 locateFile：Emscripten 胶水否则会 new URL('mozjpeg_*.wasm', import.meta.url)，而 blob 地址不能当基准 → Invalid URL。
    // wasm 模块已经给了（instantiateWasm），这个地址不会真的去下载
    const opts = { locateFile: (f) => f };
    if (m.jpegDec) initJpegDec(m.jpegDec, opts);
    if (m.jpegEnc) initJpegEnc(m.jpegEnc, opts);
    return;
  }
  try {
    let out;
    if (m.t === 'png') out = optimise(m.bytes, m.level, false, false); // 不改透明像素的颜色：像素逐个不变
    else if (m.t === 'jpeg') out = new Uint8Array(await encodeJpeg(await decodeJpeg(m.bytes), { quality: m.quality }));
    self.postMessage({ id: m.id, bytes: out }, [out.buffer]);
  } catch (e) {
    self.postMessage({ id: m.id, error: String((e && e.message) || e) });
  }
};
