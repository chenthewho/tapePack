import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { splitBigFiles, buildOutputs, MAX_CHAIN_FILE } from '../packages/core/src/assemble.mjs';
import { extractAll } from '../packages/core/src/tpk.mjs';

const gzip = async (u8) => new Uint8Array(gunzipSync.length ? (await import('node:zlib')).gzipSync(u8, { mtime: 0 }) : u8);
const enc = new TextEncoder();

test('splitBigFiles：超阈值文件拆分、小文件不动、可拼回原样', () => {
  const big = new Uint8Array(1_000).map((_, i) => i & 0xff);
  const { files, splits } = splitBigFiles([
    { path: 'wasm/big.bin', bytes: big },
    { path: 'a.txt', bytes: enc.encode('hi') },
  ], 300);
  assert.equal(splits.length, 1);
  assert.equal(splits[0].parts, 4); // 1000B / 300B
  assert.deepEqual(files.map((f) => f.path), ['wasm/big.bin.tpkpart0', 'wasm/big.bin.tpkpart1', 'wasm/big.bin.tpkpart2', 'wasm/big.bin.tpkpart3', 'a.txt']);
  const re = files.filter((f) => f.path.startsWith('wasm/')).sort((a, b) => a.path.localeCompare(b.path)).flatMap((f) => [...f.bytes]);
  assert.deepEqual(re, [...big]);
  // 未超阈值：原样
  const no = splitBigFiles([{ path: 'x', bytes: new Uint8Array(100) }], 300);
  assert.equal(no.splits.length, 0);
  assert.equal(no.files[0].path, 'x');
});

test('buildOutputs：存储组多卷（每卷 ≤ 8.4MB），跨卷可完整还原', async () => {
  // 3 个 3.5MB 二进制 → 每卷装 2 个（7MB ≤ 8MB 预算）→ 2 卷
  const files = [0, 1, 2].map((i) => ({ path: `b${i}.bin`, bytes: new Uint8Array(3_500_000).fill(i + 1) }));
  const { outputs, groups } = await buildOutputs(files, { gzip });
  const stored = outputs.filter((o) => o.group === 'stored');
  assert.equal(stored.length, 2);
  assert.equal(stored[0].path, 'g0.tpk'); // 只有存储组 → g0 起
  assert.equal(stored[1].path, 'g0b.tpk');
  for (const o of stored) assert.ok(o.bytes.length <= MAX_CHAIN_FILE, o.path);
  assert.deepEqual(groups, [['g0.tpk', 0], ['g0b.tpk', 0]]);
  // 跨卷还原全部内容
  const all = new Map();
  for (const o of stored) for (const [p, b] of extractAll(o.bytes)) all.set(p, b);
  assert.equal(all.size, 3);
  assert.equal(all.get('b2.bin').length, 3_500_000);
});

test('buildOutputs：文本+存储混合，文本按预算多卷', async () => {
  // 真实大文本（每文件 30KB），预算 20KB → 每卷 1 文件 → 8 卷
  const text = [];
  for (let i = 0; i < 8; i++) text.push({ path: `t${i}.js`, bytes: enc.encode('var s = "' + 'a'.repeat(30_000) + '";') });
  const { outputs, groups } = await buildOutputs([
    ...text,
    { path: 'x.png', bytes: new Uint8Array(1024).fill(7) },
  ], { gzip, textBudget: 20_000 });
  const t = outputs.filter((o) => o.group === 'text');
  const s = outputs.filter((o) => o.group === 'stored');
  assert.equal(t.length, 8, `应 8 卷文本，实际 ${t.length}`);
  assert.equal(s.length, 1);
  for (const o of outputs) assert.ok(o.bytes.length <= MAX_CHAIN_FILE);
  assert.equal(s[0].path, 'g1.tpk');
  assert.deepEqual(groups[0], ['g0.tpk', 1]);
  // 全部文本可解回且内容一致
  const got = new Map();
  for (const o of t) for (const [p, b] of extractAll(new Uint8Array(gunzipSync(o.bytes)))) got.set(p, b);
  assert.equal(got.size, 8);
  assert.deepEqual([...got.get('t7.js')], [...text[7].bytes]);
});

test('单文件压缩后仍超 8.4MB → 明确报错（平台硬限制）', async () => {
  const huge = { path: 'only.bin', bytes: new Uint8Array(MAX_CHAIN_FILE + 100) };
  await assert.rejects(() => buildOutputs([huge], { gzip }), /超限/);
});
