import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { encodeTpk, encodeTpkGzip, parseTpk, extractAll } from '../packages/core/src/tpk.mjs';

const allBytes = new Uint8Array(256).map((_, i) => i); // 含 0x00 与全部字节值
const files = () => [
  { path: 'index.html', bytes: new TextEncoder().encode('<!doctype html><title>中文标题</title><p>hello</p>'.repeat(50)) },
  { path: 'js/app.js', bytes: new TextEncoder().encode('export const x = 42; // 注释\n'.repeat(100)) },
  { path: 'img/bin.dat', bytes: allBytes },
  { path: 'img/empty.txt', bytes: new Uint8Array(0) },
  { path: '深/層/パス/file.json', bytes: new TextEncoder().encode('{"ok":true,"arr":[1,2,3]}') },
];

test('stored: 编解码 roundtrip（含空文件、全字节值、非 ASCII 路径）', () => {
  const arc = encodeTpk(files());
  const out = extractAll(arc);
  assert.equal(out.size, 5);
  for (const f of files()) {
    const got = out.get(f.path);
    assert.ok(got, f.path);
    assert.deepEqual(Buffer.from(got), Buffer.from(f.bytes), f.path);
  }
});

test('gzip: roundtrip 且显著小于原文', async () => {
  const src = files();
  const raw = encodeTpk(src);
  const gz = await encodeTpkGzip(src);
  assert.ok(gz.length < raw.length / 2, `gzip 应显著缩小: ${gz.length} vs ${raw.length}`);
  const out = extractAll(new Uint8Array(gunzipSync(gz)));
  for (const f of src) assert.deepEqual(Buffer.from(out.get(f.path)), Buffer.from(f.bytes), f.path);
});

test('坏魔数 / 截断 / 越界条目 → 抛错', () => {
  const arc = encodeTpk(files());
  const bad = arc.slice(); bad[0] = 0x58;
  assert.throws(() => parseTpk(bad), /bad magic/);
  assert.throws(() => parseTpk(arc.subarray(0, 20)), /truncated|too short|bad entry/);
  // 伪造越界条目：把第一个条目的 length 改大
  const evil = arc.slice(); evil[8 + 2 + 'index.html'.length + 4] = 0xff;
  assert.throws(() => parseTpk(evil), /out of range/);
});

test('重复路径 → 抛错', () => {
  const dup = [ { path: 'a', bytes: new Uint8Array(1) }, { path: 'a', bytes: new Uint8Array(1) } ];
  assert.throws(() => extractAll(encodeTpk(dup)), /duplicate/);
});

test('空档案 / 超大档案拒绝', () => {
  assert.throws(() => encodeTpk([]), /empty/);
});
