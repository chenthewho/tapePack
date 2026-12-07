// JPEG 元数据检查：有损重编码前要跳过的图（拍摄方向 / 广色域配置文件）
import test from 'node:test';
import assert from 'node:assert/strict';
import { jpegKeepsMeta } from '../packages/core/src/jpeg-meta.mjs';

const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
const u16 = (v, le) => (le ? [v & 255, v >> 8] : [v >> 8, v & 255]);
const u32 = (v, le) => { const b = [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]; return le ? b.reverse() : b; };
const seg = (marker, payload) => [0xff, marker, ...u16(payload.length + 2, false), ...payload];
const jpeg = (...segs) => new Uint8Array([0xff, 0xd8, ...segs.flat(), ...seg(0xda, [1, 1, 0, 0, 63, 0]), 0x12, 0x34, 0xff, 0xd9]);

function exif(orientation, le) {
  const tiff = [...ascii(le ? 'II' : 'MM'), ...u16(42, le), ...u32(8, le), ...u16(1, le), ...u16(0x0112, le), ...u16(3, le), ...u32(1, le), ...u16(orientation, le), 0, 0, ...u32(0, le)];
  return seg(0xe1, [...ascii('Exif'), 0, 0, ...tiff]);
}
function icc([r, g, b], { seq = 1, count = 1 } = {}) {
  const head = new Array(128).fill(0);
  ascii('RGB ').forEach((c, i) => { head[16 + i] = c; });
  const tags = [['rXYZ', r], ['gXYZ', g], ['bXYZ', b]];
  const table = [...u32(tags.length, false)], data = [];
  const base = 128 + 4 + tags.length * 12;
  tags.forEach(([sig, xyz], k) => {
    table.push(...ascii(sig), ...u32(base + k * 20, false), ...u32(20, false));
    data.push(...ascii('XYZ '), 0, 0, 0, 0, ...xyz.flatMap((v) => u32(Math.round(v * 65536) >>> 0, false)));
  });
  return seg(0xe2, [...ascii('ICC_PROFILE'), 0, seq, count, ...head, ...table, ...data]);
}
const SRGB = [[0.4361, 0.2225, 0.0139], [0.3851, 0.7169, 0.0971], [0.1431, 0.0606, 0.7141]];
const P3 = [[0.5151, 0.2412, -0.0011], [0.2919, 0.6922, 0.0419], [0.1571, 0.0666, 0.7841]];

test('没有元数据 / 方向正常：可以重编码', () => {
  assert.equal(jpegKeepsMeta(jpeg()), null);
  assert.equal(jpegKeepsMeta(jpeg(exif(1, true))), null);
});

test('拍摄方向 ≠ 1：跳过（大端 / 小端 TIFF）', () => {
  assert.equal(jpegKeepsMeta(jpeg(exif(6, true))), 'orientation');
  assert.equal(jpegKeepsMeta(jpeg(exif(8, false))), 'orientation');
});

test('sRGB 配置文件可以丢；广色域 / 分段的配置文件跳过', () => {
  assert.equal(jpegKeepsMeta(jpeg(icc(SRGB))), null);
  assert.equal(jpegKeepsMeta(jpeg(exif(1, false), icc(SRGB))), null);
  assert.equal(jpegKeepsMeta(jpeg(icc(P3))), 'icc');
  assert.equal(jpegKeepsMeta(jpeg(icc(SRGB, { count: 2 }))), 'icc');
});

test('不是 JPEG', () => {
  assert.equal(jpegKeepsMeta(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), 'not-jpeg');
});
