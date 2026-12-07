import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { gzipSync, gunzipSync } from 'node:zlib';
import { classifyLazy } from '../packages/core/src/firstscreen.mjs';
import { buildOutputs, embedVolumes, renderLoaderHtml, renderEntries, renderBootJs, needsLazyRuntime, G_GZIP, G_LAZY, INDEX_PATH, BOOT_PATH } from '../packages/core/src/assemble.mjs';
import { assembleArchive } from '../packages/core/src/archive.mjs';
import { planLazy, strategyOptions, strategySummary } from '../packages/core/src/strategy.mjs';
import { parseLoaderGroups, volumesOf, archiveState, resolveBaseFile } from '../packages/core/src/incremental.mjs';
import { extractAll } from '../packages/core/src/tpk.mjs';

const template = fs.readFileSync(new URL('../packages/core/src/loader-template.html', import.meta.url), 'utf8');
const enc = new TextEncoder();
const f = (path, text) => ({ path, bytes: typeof text === 'string' ? enc.encode(text) : text });
const bin = (n, fill = 7) => new Uint8Array(n).fill(fill);
const io = { gzip: async (u8) => new Uint8Array(gzipSync(u8, { mtime: 0 })), gunzip: async (u8) => new Uint8Array(gunzipSync(u8)) };

// Vite 式站点：入口模块 + 懒加载路由（含一个路由间共享的静态依赖）+ 路由样式（JS 运行时插入）+ 图片
const viteLike = () => [
  f('index.html', '<title>t</title><link rel="icon" href="/favicon.svg"><script type="module" src="/assets/index.js"></script><link rel="stylesheet" href="/assets/index.css"><img src="/assets/logo.png">'),
  f('assets/index.js', 'import{h}from"./vendor.js";const m=["assets/About.css"];const A=()=>import(`./About.js`),B=()=>import("./Gallery.js");fetch("data.json");'),
  f('assets/vendor.js', 'export const h=1'),
  f('assets/About.js', 'import{s}from"./shared.js";import{h}from"./vendor.js";export default s'),
  f('assets/Gallery.js', 'import{s}from"./shared.js";export const img="/assets/hero.png"'),
  f('assets/shared.js', 'export const s=1'),
  f('assets/About.css', '.a{background:url(/assets/about-bg.png)}'),
  f('assets/index.css', '@font-face{src:url(/assets/f.woff2)}body{background:url(/assets/bg.png)}'),
  f('assets/logo.png', bin(10)), f('assets/hero.png', bin(10)), f('assets/bg.png', bin(10)), f('assets/about-bg.png', bin(10)),
  f('assets/f.woff2', bin(10)), f('favicon.svg', '<svg/>'), f('data.json', '{}'),
];

test('classifyLazy：图片 / 懒加载路由及其独有依赖 / 路由样式延后；首屏样式引用的图片、字体、数据、svg、入口闭包留首屏', () => {
  const lazy = classifyLazy(viteLike());
  assert.deepEqual([...lazy].sort(), ['assets/About.css', 'assets/About.js', 'assets/Gallery.js', 'assets/about-bg.png', 'assets/hero.png', 'assets/logo.png', 'assets/shared.js']);
});

test('classifyLazy：延后模块之间成环 → 留首屏；起 Worker 的站点不分；打包器文件不参与', () => {
  const cyc = [
    f('index.html', '<script type="module" src="a.js"></script>'),
    f('a.js', 'import("./b.js");import("./d.js")'),
    f('b.js', 'import"./c.js"'), f('c.js', 'import"./b.js"'), f('d.js', 'export default 1'),
  ];
  assert.deepEqual([...classifyLazy(cyc)], ['d.js']);
  const worker = [f('index.html', '<script src="a.js"></script><img src="x.png">'), f('a.js', 'new Worker("w.js")'), f('x.png', bin(4))];
  assert.equal(classifyLazy(worker).size, 0);
  // import.meta.url 本身不妨碍分卷（Vite 预加载助手就用它）
  assert.ok(classifyLazy([f('index.html', '<script type="module" src="a.js"></script><img src="x.png">'), f('a.js', 'new URL("x",import.meta.url)'), f('x.png', bin(4))]).has('x.png'));
  assert.ok(!classifyLazy([f(BOOT_PATH, 'x'), f('index.html', '<img src="i.png">'), f('i.png', bin(4))]).has(BOOT_PATH));
});

test('classifyLazy：只经运行时 fetch 的 wasm 延后；切片文件按原路径判断，各分片一起延后；首屏引用的留首屏', async () => {
  const { splitBigFiles } = await import('../packages/core/src/assemble.mjs');
  const site = [
    f('index.html', '<script type="module" src="/a.js"></script><video src="/big.mp4"></video><link rel="preload" href="/eager.wasm" as="fetch">'),
    f('a.js', 'const u="/esbuild.wasm";fetch(u);fetch("/small.wasm")'),
    f('esbuild.wasm', bin(2500)), f('small.wasm', bin(500)), f('big.mp4', bin(2500)), f('eager.wasm', bin(2500)),
  ];
  const { files } = splitBigFiles(site, 1000);
  const lazy = classifyLazy(files);
  assert.deepEqual([...lazy].sort(), ['big.mp4.tpkpart0', 'big.mp4.tpkpart1', 'big.mp4.tpkpart2', 'esbuild.wasm.tpkpart0', 'esbuild.wasm.tpkpart1', 'esbuild.wasm.tpkpart2', 'small.wasm']);
});

test('buildOutputs：首屏 / 延后各自成卷，卷表带标志，卷索引列出存储卷与延后卷；延后太少并回首屏', async () => {
  const files = viteLike().map((x) => (/\.png$/.test(x.path) ? { ...x, bytes: bin(20_000, x.path.length) } : x));
  const lazy = classifyLazy(files);
  const { outputs, groups } = await buildOutputs(files, { ...io, lazy, lazyTextMin: 0 });
  assert.deepEqual(groups, [['g0.tpk', G_GZIP], ['g1.tpk', 0], ['g2.tpk', G_GZIP | G_LAZY], ['g3.tpk', G_LAZY]]);
  const ix = JSON.parse(new TextDecoder().decode(extractAll(new Uint8Array(gunzipSync(outputs[0].bytes))).get(INDEX_PATH))).vols;
  assert.deepEqual(Object.keys(ix), ['g1.tpk', 'g2.tpk', 'g3.tpk']);
  assert.deepEqual(ix['g3.tpk'].map((e) => e[0]).sort(), ['assets/about-bg.png', 'assets/hero.png', 'assets/logo.png']);
  assert.ok(ix['g2.tpk'].some((e) => e[0] === 'assets/About.js'));
  assert.ok(outputs.find((o) => o.path === 'g3.tpk').lazy);
  // 缺省门槛：路由文本只有几十字节 → 并回 g0；图片 60KB 够单独成卷
  const d = await buildOutputs(files, { ...io, lazy });
  assert.deepEqual(d.groups.map((g) => g[0]), ['g0.tpk', 'g1.tpk', 'g3.tpk']);
  // 增量层卷名
  const dl = await buildOutputs(files, { ...io, lazy, lazyTextMin: 0, names: { text: 'd2', stored: 'd2s', lazyText: 'd2l', lazyStored: 'd2m' } });
  assert.deepEqual(dl.groups.map((g) => g[0]), ['d2.tpk', 'd2s.tpk', 'd2l.tpk', 'd2m.tpk']);
});

test('buildOutputs：延后的 wasm / 切片按原路径进延后卷，且与懒加载 JS 分卷（等小模块不必等几 MB）', async () => {
  const files = [
    f('index.html', '<script src="a.js"></script>'), f('a.js', 'fetch("/x.wasm")'),
    f('lazy1.js', 'x'.repeat(20_000)), f('x.wasm.tpkpart0', bin(30_000, 1)), f('x.wasm.tpkpart1', bin(30_000, 2)), f('lazy2.js', 'y'.repeat(20_000)),
  ];
  const { outputs, groups } = await buildOutputs(files, { ...io, lazy: new Set(['lazy1.js', 'lazy2.js', 'x.wasm']), textBudget: 200_000 });
  const lazyVols = outputs.filter((o) => o.lazy).map((o) => [o.path, [...extractAll(new Uint8Array(gunzipSync(o.bytes))).keys()].sort()]);
  assert.deepEqual(lazyVols, [['g2.tpk', ['lazy1.js', 'lazy2.js']], ['g2b.tpk', ['x.wasm.tpkpart0', 'x.wasm.tpkpart1']]]);
  assert.ok(groups.every(([p, fl]) => p === 'g0.tpk' || fl & G_LAZY));
});

test('embedVolumes：首屏卷要么全部内嵌（总量受限），要么都不内嵌；延后卷、保留卷不内嵌；all 全部内嵌', () => {
  const o = (path, n, extra = {}) => ({ path, bytes: bin(n), ...extra });
  // 首屏 g0 + g1b 合计 7KB ≤ 10KB → 都内嵌；延后 g3 不内嵌
  const a = embedVolumes([o('g0.tpk', 6000), o('g1b.tpk', 1000), o('g3.tpk', 5000, { lazy: true })], [['g0.tpk', 1], ['g1b.tpk', 0], ['g3.tpk', 2]], { max: 10_000 });
  assert.deepEqual(a.groups.map((g) => !!g[2]), [true, true, false]);
  assert.deepEqual(a.outputs.map((x) => x.path), ['g3.tpk']);
  assert.equal(Buffer.from(a.groups[0][2], 'base64').length, 6000);
  // 有一个首屏卷放不进（8KB + 6KB > 10KB）→ 反正要读链，一个都不内嵌（极小卷内嵌了也会在每次更新时随入口重传）
  const b = embedVolumes([o('g0.tpk', 6000), o('g1.tpk', 8000), o('g1b.tpk', 500), o('g3.tpk', 100, { lazy: true })], [['g0.tpk', 1], ['g1.tpk', 0], ['g1b.tpk', 0], ['g3.tpk', 2]], { max: 10_000 });
  assert.equal(b.embedded.length, 0);
  // 增量：沿用的旧首屏卷在链上（保留卷）→ 新的增量卷内嵌也不省时间
  const c = embedVolumes([o('g0.tpk', 3000, { keep: true }), o('d1.tpk', 200)], [['g0.tpk', 1], ['d1.tpk', 1]], { max: 10_000 });
  assert.equal(c.embedded.length, 0);
  // 增量：旧首屏卷已内嵌 → 新增量卷一起内嵌（计入总量）
  const d = embedVolumes([o('d1.tpk', 2000)], [['g0.tpk', 1, 'A'.repeat(8000)], ['d1.tpk', 1]], { max: 10_000 });
  assert.deepEqual(d.embedded.map((x) => x.path), ['d1.tpk']);
  assert.equal(embedVolumes([o('d1.tpk', 5000)], [['g0.tpk', 1, 'A'.repeat(8000)], ['d1.tpk', 1]], { max: 10_000 }).embedded.length, 0);
  const all = embedVolumes([o('g0.tpk', 6000), o('g1.tpk', 8000), o('d1.tpk', 50, { keep: true })], [['g0.tpk', 1], ['g1.tpk', 0], ['d1.tpk', 1]], { all: true });
  assert.deepEqual(all.outputs.map((x) => x.path), ['d1.tpk']); // 保留卷在链上，不内嵌
  assert.equal(embedVolumes([o('g0.tpk', 600)], [['g0.tpk', 1]], { max: 0 }).embedded.length, 0);
});

test('入口：卷表（含 base64）可解析回来；引导段按卷表剥离延后 / 内嵌处理，四种组合均为合法脚本', async () => {
  const site = [f('index.html', '<title>t</title>')];
  const script = (html) => html.match(/<script>\n([\s\S]*?)<\/script>/)[1];
  for (const groups of [[['g0.tpk', 1]], [['g0.tpk', 1, 'H4sIAAAA'], ['g3.tpk', 2]], [['g0.tpk', 1, 'QUJD']], [['g0.tpk', 1], ['g3.tpk', 2]]]) {
    const html = renderLoaderHtml(template, site, groups);
    assert.deepEqual(parseLoaderGroups(html), groups);
    assert.ok(!/TPK_(LAZY|EMB)/.test(html));
    assert.equal(html.includes('atob('), groups.some((g) => g[2]));
    assert.equal(html.includes('.tpk-index.json\') { Object.assign'), groups.some((g) => g[1] & 2 && !g[2]));
    assert.doesNotThrow(() => new vm.Script(script(html)));
  }
  // 多页：内嵌卷放进 tpk-base.js（卷表里记 1），各页入口先引用它；增量时沿用基准的 baseFile，新内嵌的留在卷表里
  const pages = [...site, f('b.html', '<title>b</title>')];
  const multi = await renderEntries(template, pages, [['g0.tpk', 1, 'QUJD']]);
  const loaderG = parseLoaderGroups(multi.find((e) => e.path === 'tpk-loader.js').text);
  assert.deepEqual(loaderG, [['g0.tpk', 1, 1]]);
  const baseJs = multi.find((e) => e.path === 'tpk-base.js').text;
  assert.deepEqual(resolveBaseFile(loaderG, baseJs), { groups: [['g0.tpk', 1, 'QUJD']], baseFile: new Set(['g0.tpk']) });
  assert.equal(resolveBaseFile(loaderG, null), null);
  assert.ok(multi.find((e) => e.path === 'b.html').text.includes('<script src="tpk-base.js"></script><script>var TPK='));
  const delta = await renderEntries(template, pages, [['g0.tpk', 1, 'QUJD'], ['d1.tpk', 1, 'REVG']], { baseFile: new Set(['g0.tpk']) });
  assert.equal(delta.find((e) => e.path === 'tpk-base.js').text, baseJs, '增量时 tpk-base.js 不变');
  assert.deepEqual(parseLoaderGroups(delta.find((e) => e.path === 'tpk-loader.js').text), [['g0.tpk', 1, 1], ['d1.tpk', 1, 'REVG']]);
  assert.doesNotThrow(() => new vm.Script(multi.find((e) => e.path === 'tpk-loader.js').text));
  // 旧产物的卷表照样能读
  assert.deepEqual(parseLoaderGroups('var G=[["g0.tpk",1],["g1.tpk",0]];'), [['g0.tpk', 1], ['g1.tpk', 0]]);
});

test('渲染段：延后支持按需保留（含标志串），十六种组合均为合法脚本', () => {
  for (const worker of [false, true]) for (const modules of [false, true]) for (const runtime of [false, true]) for (const lazy of [false, true]) {
    const js = renderBootJs(template, [], { worker, modules, runtime, lazy });
    assert.ok(!/TPK_[A-Z]+[{}]/.test(js), 'markers left');
    assert.equal(js.includes('data-tpkp-'), lazy);
    assert.equal(js.includes('window.__tpkI ='), lazy && modules);
    assert.doesNotThrow(() => new vm.Script(js), `${worker}/${modules}/${runtime}/${lazy}`);
  }
  assert.equal(needsLazyRuntime(viteLike()), false); // 图片 40B、路由几十字节：不到门槛
  assert.equal(needsLazyRuntime(viteLike(), { lazyStoredMin: 0 }), true);
  assert.equal(needsLazyRuntime(viteLike(), { lazy: false, lazyStoredMin: 0 }), false);
});

test('assembleArchive：有延后卷却配了不带延后支持的渲染段 → 报错', async () => {
  const files = [f(BOOT_PATH, renderBootJs(template, [], { lazy: false })), f('index.html', '<img src="a.png">'), f('a.png', bin(20_000))];
  await assert.rejects(() => assembleArchive(files, io), /延后卷支持/);
  const ok = [f(BOOT_PATH, renderBootJs(template, [], { lazy: true })), ...files.slice(1)];
  const r = await assembleArchive(ok, { ...io, costRatio: Infinity });
  assert.deepEqual(r.groups.map((g) => [g[0], g[1], !!g[2]]), [['g0.tpk', 1, true], ['g3.tpk', 2, false]]);
});

test('增量：内嵌的旧卷随卷表沿用（不当链上文件保留），变化的图片进延后增量卷，按索引还原不下载延后卷', async () => {
  const boot = f(BOOT_PATH, renderBootJs(template, [], { lazy: true }));
  const v1 = [boot, f('index.html', '<img src="a.png"><img src="b.png">'), f('a.png', bin(20_000, 1)), f('b.png', bin(20_000, 2))];
  const first = await assembleArchive(v1, { ...io, costRatio: Infinity });
  assert.ok(first.groups[0][2], 'g0 内嵌');
  // 链上读回的形态：卷表从入口解析，延后卷只有路径（索引在内嵌的 g0 里）
  const html = renderLoaderHtml(template, v1, first.groups);
  const groups = parseLoaderGroups(html);
  const base = { groups, volumes: volumesOf(groups) };
  assert.ok(base.volumes[0].embedded && base.volumes[0].bytes.length > 0 && !base.volumes[1].bytes);
  const st = await archiveState(base.volumes, io);
  assert.deepEqual([...st.files.keys()].sort(), [BOOT_PATH, 'a.png', 'b.png', 'index.html'].sort());

  const v2 = [...v1.slice(0, 3), f('b.png', bin(20_000, 3))];
  const r = await assembleArchive(v2, { ...io, base });
  assert.equal(r.incremental.mode, 'delta');
  assert.deepEqual(r.incremental.stats.changed, ['b.png']);
  assert.ok(!r.outputs.some((o) => o.path === 'g0.tpk'), '内嵌卷不是链上文件');
  assert.ok(r.outputs.some((o) => o.path === 'g3.tpk' && o.keep));
  assert.equal(r.groups[0][2], groups[0][2], '旧的内嵌卷原样带上');
  assert.deepEqual(r.groups.slice(2).map((g) => [g[0], g[1]]), [['d1.tpk', G_GZIP], ['d1m.tpk', G_LAZY]]);
  // 新卷表合入后：b.png 取新版
  const vols = [...base.volumes, ...volumesOf(r.groups.slice(2)).map((v) => ({ ...v, bytes: v.bytes || r.outputs.find((o) => o.path === v.path)?.bytes || r.embedded.find((o) => o.path === v.path)?.bytes }))];
  const st2 = await archiveState(vols, io);
  assert.equal(st2.files.get('b.png').vol, 'd1m.tpk');
});

// —— 加载策略：按多花的 gas 占整站的比例，每个站点自动选 ——
const rand = (n, seed) => { const u = new Uint8Array(n); let x = seed; for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) >>> 0; u[i] = x >>> 24; } return u; };
const bootOf = (lazy) => f(BOOT_PATH, renderBootJs(template, [], { lazy }));

test('planLazy：分卷不能让首屏变快、或多花的 gas 占比太高时不分；图片多的站点分卷', () => {
  const small = [f('index.html', '<img src="a.png">'), f('a.png', rand(17_000, 1))];
  const p1 = planLazy(small);
  assert.equal(p1.reason, 'no-gain'); // 首屏最慢的一卷只少 14KB
  assert.equal(p1.lazy, false);
  const big = [f('index.html', '<img src="a.png"><img src="b.png">'), f('a.png', rand(300_000, 2)), f('b.png', rand(300_000, 3))];
  const p2 = planLazy(big);
  assert.equal(p2.reason, 'ok');
  assert.ok(p2.on && p2.ratio < 0.01 && p2.lazy.has('a.png'));
  const p3 = planLazy(big, { costRatio: 0.001 });
  assert.equal(p3.reason, 'cost');
  assert.ok(p3.ratio > 0.001 && p3.lazy === false);
  assert.equal(planLazy(small, { costRatio: Infinity }).on, true);
  assert.equal(planLazy(small, { lazy: false }).reason, 'off');
  assert.equal(planLazy([f('index.html', '<p>x</p>')]).reason, 'none');
  // 主包本来就比图片大（Vite 应用）：把图片挪走首屏也不会更快 → 不分；speed 档照分
  const app = [f('index.html', '<script src="a.js"></script><img src="h.png">'), f('a.js', Array.from({ length: 30_000 }, (_, i) => 'v' + ((i * 7919) % 104729)).join(';')), f('h.png', rand(40_000, 5))];
  assert.equal(planLazy(app).reason, 'no-gain');
  assert.equal(planLazy(app, { costRatio: Infinity }).on, true);
});

test('首屏卷内嵌：多页小站多花的 gas 占比高 → 不内嵌；图片多的站点首屏卷小 → 内嵌', async () => {
  const pages = (n) => Array.from({ length: n }, (_, i) => f(i ? `p${i}.html` : 'index.html', `<title>${i}</title><p>${'页面内容 '.repeat(200)}${i}</p>`));
  const small = await assembleArchive([bootOf(false), ...pages(4)], io);
  assert.equal(small.embedPlan.reason, 'cost');
  assert.ok(small.embedPlan.ratio > 0.05);
  assert.ok(!small.groups[0][2] && small.baseFile.size === 0 && !small.embedded.length, '首屏卷留作链上文件');
  const big = await assembleArchive([bootOf(true), ...pages(4), f('a.png', rand(400_000, 4))], io);
  assert.equal(big.embedPlan.reason, 'ok');
  assert.ok(big.embedPlan.ratio < 0.01 && big.groups[0][2], '首屏卷内嵌');
  assert.deepEqual([...big.baseFile], ['g0.tpk'], '多页：进 tpk-base.js');
  assert.ok(big.groups.some((g) => g[0] === 'g3.tpk' && g[1] & G_LAZY && !g[2]));
  // speed 档照旧内嵌；gas 档不内嵌
  const speed = await assembleArchive([bootOf(false), ...pages(4)], { ...io, ...strategyOptions({ strategy: 'speed' }) });
  assert.ok(speed.groups[0][2] && speed.embedPlan.reason === 'ok');
  const gas = await assembleArchive([bootOf(true), ...pages(4), f('a.png', rand(400_000, 4))], { ...io, ...strategyOptions({ strategy: 'gas' }) });
  assert.ok(!gas.groups[0][2] && gas.embedPlan.reason === 'off');
  assert.deepEqual(strategyOptions({ strategy: 'gas' }), { mode: 'gas', lazy: false, embedMax: 0, costRatio: 0.05 });
  assert.throws(() => strategyOptions({ strategy: 'fast' }), /auto/);
  assert.equal(strategySummary('auto', { reason: 'none' }, small.embedPlan).priority, 'gas');
  assert.equal(strategySummary('auto', { on: true, reason: 'ok', gas: 1, ratio: 0.001 }, big.embedPlan).priority, 'speed');
});
