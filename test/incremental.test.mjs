import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { sha256 } from 'ethers';
import { buildOutputs, splitBigFiles, renderEntries } from '../packages/core/src/assemble.mjs';
import { planDelta, archiveState, parseLoaderGroups, DEL_PATH } from '../packages/core/src/incremental.mjs';

const enc = new TextEncoder();
const io = {
  gzip: async (u8) => new Uint8Array(gzipSync(u8, { mtime: 0 })),
  gunzip: async (u8) => new Uint8Array(gunzipSync(u8)),
};
const f = (path, text) => ({ path, bytes: typeof text === 'string' ? enc.encode(text) : text });
const rand = (n, seed = 1) => new Uint8Array(n).map((_, i) => ((i * 2654435761 + seed * 97) >>> 13) & 0xff);
const toBase = (outputs, groups) => ({ groups, volumes: groups.map(([p, gz]) => ({ path: p, gz, bytes: outputs.find((o) => o.path === p).bytes })) });
// 模拟链上读取：存储卷不下载（不给字节），靠文本层里的索引
const indexOnly = (base) => ({ ...base, volumes: base.volumes.map((v) => (v.gz ? v : { path: v.path, gz: v.gz })) });

async function full(files) {
  const { outputs, groups } = await buildOutputs(files, io);
  return toBase(outputs, groups);
}
// 增量结果按 loader 语义重建，必须与新版站点逐文件一致
async function assertSame(result, files) {
  const st = await archiveState(toBase(result.outputs, result.groups).volumes, io);
  assert.deepEqual([...st.files.keys()].sort(), files.map((x) => x.path).sort());
  for (const x of files) assert.equal(st.files.get(x.path).sha, sha256(x.bytes).slice(2, 34), x.path);
}

const v1 = [
  f('index.html', '<h1>首页</h1>'.repeat(50)), f('about.html', '<h1>关于</h1>'.repeat(50)),
  f('css/site.css', 'body{color:red}'.repeat(80)), f('js/app.js', 'console.log(1);'.repeat(80)),
  f('img/a.png', rand(30_000, 1)), f('img/b.png', rand(30_000, 2)),
];

test('无变化：mode=same，原样保留旧卷，卷表不变', async () => {
  const base = await full(v1);
  const r = await planDelta(v1, base, io);
  assert.equal(r.mode, 'same');
  assert.deepEqual(r.groups, base.groups);
  assert.deepEqual(r.outputs.map((o) => o.path), base.volumes.map((v) => v.path));
});

test('改一个文本文件：只出 d1.tpk（仅含该文件），旧卷保留', async () => {
  const base = await full(v1);
  const v2 = v1.map((x) => x.path === 'about.html' ? f('about.html', '<h1>关于（改）</h1>') : x);
  const r = await planDelta(v2, base, io);
  assert.equal(r.mode, 'delta');
  assert.deepEqual(r.stats.changed, ['about.html']);
  assert.deepEqual(r.groups, [...base.groups, ['d1.tpk', 1]]);
  const d1 = r.outputs.find((o) => o.path === 'd1.tpk');
  assert.ok(d1.bytes.length < 200, '增量卷应极小：' + d1.bytes.length);
  await assertSame(r, v2);
});

test('增删文件 + 连续第二次增量：删除清单生效，d2 叠在 d1 之上', async () => {
  const base = await full(v1);
  const v2 = [...v1.filter((x) => x.path !== 'js/app.js'), f('new.html', '新页面')];
  const r1 = await planDelta(v2, base, io);
  assert.deepEqual(r1.stats.removed, ['js/app.js']);
  await assertSame(r1, v2);
  const inner = gunzipSync(r1.outputs.find((o) => o.path === 'd1.tpk').bytes);
  assert.ok(inner.includes(Buffer.from(DEL_PATH)));
  // 第二次：把删掉的文件加回来、再改一页
  const v3 = [...v2.map((x) => x.path === 'index.html' ? f('index.html', '<h1>首页 v3</h1>') : x), f('js/app.js', 'console.log(3)')];
  const r2 = await planDelta(v3, toBase(r1.outputs, r1.groups), io);
  assert.equal(r2.mode, 'delta');
  assert.equal(r2.stats.delta, 2);
  assert.deepEqual(r2.groups.map((g) => g[0]), [...r1.groups.map((g) => g[0]), 'd2.tpk']);
  await assertSame(r2, v3);
});

test('只换一张图：只出存储增量卷 d1s.tpk', async () => {
  const base = await full(v1);
  const v2 = v1.map((x) => x.path === 'img/b.png' ? f('img/b.png', rand(30_000, 9)) : x);
  const r = await planDelta(v2, base, io);
  // 增量层：d1.tpk 只含存储卷索引，d1s.tpk 只含这张图
  assert.deepEqual(r.groups.slice(base.groups.length), [['d1.tpk', 1], ['d1s.tpk', 0]]);
  const d = r.outputs.find((o) => o.path === 'd1s.tpk');
  assert.ok(d.bytes.length < 31_000, '只含一张图');
  await assertSame(r, v2);
});

test('大文件分片数变少：旧的多余分片被删除，拼回不会混入旧片', async () => {
  const big1 = splitBigFiles([f('w.bin', rand(3000, 3))], 1000).files; // 3 片
  const base = await full([f('index.html', 'x'), ...big1]);
  const big2 = splitBigFiles([f('w.bin', rand(1800, 4))], 1000).files; // 2 片
  const v2 = [f('index.html', 'x'), ...big2];
  const r = await planDelta(v2, base, { ...io, staleRatio: 1 }); // 小样本过期占比必然高，这里只验证分片删除
  assert.equal(r.mode, 'delta');
  assert.ok(r.stats.removed.includes('w.bin.tpkpart2'));
  await assertSame(r, v2);
});

test('压实：过期内容超过一半、或增量卷满 8 个时改为整体重打', async () => {
  const base = await full(v1);
  const most = v1.map((x) => f(x.path, x.path.endsWith('.png') ? rand(30_000, 7) : 'changed ' + x.path));
  const r = await planDelta(most, base, io);
  assert.equal(r.mode, 'full');
  assert.match(r.reason, /过期内容/);
  // 增量卷数上限：最多 8 个，第 9 次更新整体重打
  let cur = base, files = v1;
  for (let i = 1; i <= 9; i++) {
    files = files.map((x) => x.path === 'about.html' ? f('about.html', 'v' + i) : x);
    const r2 = await planDelta(files, cur, { ...io, staleRatio: 1 });
    if (i <= 8) { assert.equal(r2.mode, 'delta', 'round ' + i); await assertSame(r2, files); cur = toBase(r2.outputs, r2.groups); }
    else { assert.equal(r2.mode, 'full'); assert.match(r2.reason, /增量卷/); }
  }
});

test('从真实 loader 入口（单页 index.html / 多页 tpk-loader.js）解析卷表', async () => {
  const template = fs.readFileSync(new URL('../packages/core/src/loader-template.html', import.meta.url), 'utf8');
  const groups = [['g0.tpk', 1], ['g1.tpk', 0], ['d1.tpk', 1], ['d1s.tpk', 0]];
  const single = await renderEntries(template, [f('index.html', '<title>t</title>')], groups);
  assert.deepEqual(parseLoaderGroups(single[0].text), groups);
  const multi = await renderEntries(template, [f('index.html', '1'), f('b.html', '2')], groups);
  assert.deepEqual(parseLoaderGroups(multi.find((e) => e.path === 'tpk-loader.js').text), groups);
  assert.equal(parseLoaderGroups('<html>普通站点</html>'), null);
});

test('存储卷只给索引（不下载大卷）：增量结果与全量字节时完全一致，旧卷以 keep 标记保留', async () => {
  const base = await full(v1);
  const v2 = v1.map((x) => x.path === 'img/b.png' ? f('img/b.png', rand(30_000, 9)) : x.path === 'about.html' ? f('about.html', '改') : x);
  const withBytes = await planDelta(v2, base, io);
  const lean = await planDelta(v2, indexOnly(base), io);
  assert.equal(lean.mode, 'delta');
  assert.deepEqual(lean.stats.changed, withBytes.stats.changed);
  assert.deepEqual(lean.groups, withBytes.groups);
  const kept = lean.outputs.filter((o) => o.keep);
  assert.deepEqual(kept.map((o) => o.path), base.volumes.map((v) => v.path));
  assert.ok(kept.filter((o) => o.group === 'stored').every((o) => !o.bytes), '存储卷不带字节');
  // 新层 + 旧层（存储卷只有索引）合起来仍能按 loader 语义还原出 v2
  const newVols = lean.outputs.filter((o) => !o.keep);
  const st = await archiveState([...indexOnly(base).volumes, ...newVols.map((o) => ({ path: o.path, gz: o.group === 'text' ? 1 : 0, bytes: o.bytes }))], io);
  for (const x of v2) assert.equal(st.files.get(x.path).sha, sha256(x.bytes).slice(2, 34), x.path);
  // 没有索引的旧档案（例如索引功能之前打的包）只给索引不行，必须给字节
  const legacy = { ...base, volumes: base.volumes.map((v) => (v.gz ? { ...v, bytes: null, path: v.path } : { path: v.path, gz: 0 })) };
  await assert.rejects(planDelta(v2, legacy, io), /既没有字节也没有索引|tpk/);
});
