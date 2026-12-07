import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { renderLoaderHtml, renderBootJs, usesWorker } from '../packages/core/src/assemble.mjs';

const template = fs.readFileSync(new URL('../packages/core/src/loader-template.html', import.meta.url), 'utf8');
const enc = new TextEncoder();
const site = (js) => [
  { path: 'index.html', bytes: enc.encode('<title>t</title><script type="module" src="app.js"></script>') },
  { path: 'app.js', bytes: enc.encode(js) },
];
const script = (html) => html.match(/<script>\n([\s\S]*?)<\/script>/)[1];

test('usesWorker：识别 new Worker / import.meta.url（含 HTML 内联），忽略非脚本文件', () => {
  assert.equal(usesWorker(site('console.log(1)')), false);
  assert.equal(usesWorker(site("new Worker(new URL('./w.js', import.meta.url))")), true);
  assert.equal(usesWorker(site("fetch(new URL('./a.wasm', import.meta.url))")), true);
  assert.equal(usesWorker([{ path: 'index.html', bytes: enc.encode("<script>new Worker('w.js')</script>") }]), true);
  assert.equal(usesWorker([{ path: 'notes.txt', bytes: enc.encode('new Worker(') }]), false);
});

test('loader 引导段：不含渲染段，合法脚本，交棒到 .tpk-boot.js', () => {
  const html = renderLoaderHtml(template, site('1'), [['g0.tpk', 1]]);
  assert.ok(!html.includes('tpk/boot') && !html.includes('function render'));
  assert.ok(html.includes('.tpk-boot.js'));
  assert.doesNotThrow(() => new vm.Script(script(html)));
});

test('渲染段：无 Worker 站点剥离垫片，有则保留；两种形态均为合法脚本', () => {
  const plain = renderBootJs(template, site('console.log(1)'));
  const worker = renderBootJs(template, site("new Worker(new URL('./w.js', import.meta.url))"));
  assert.ok(!plain.includes('workerShim') && !plain.includes('TPK_WORKER'));
  assert.ok(worker.includes('workerShim') && !worker.includes('TPK_WORKER'));
  assert.ok(plain.includes('function render'));
  for (const js of [plain, worker]) assert.doesNotThrow(() => new vm.Script(js));
});

test('渲染段：opts.worker 可强制覆盖自动判断', () => {
  assert.ok(renderBootJs(template, site('1'), { worker: true }).includes('workerShim'));
  assert.ok(!renderBootJs(template, site('new Worker("w.js")'), { worker: false }).includes('workerShim'));
});

test('多页入口：每个 HTML 一个极小入口 + 共享 tpk-loader.js；子目录页面带到根的前缀', async () => {
  const { renderEntries } = await import('../packages/core/src/assemble.mjs');
  const files = [
    { path: 'index.html', bytes: enc.encode('<title>首页</title>') },
    { path: 'docs/a.html', bytes: enc.encode('<title>A & B</title>') },
    { path: 'app.js', bytes: enc.encode('1') },
  ];
  const out = await renderEntries(template, files, [['g0.tpk', 1]]);
  assert.deepEqual(out.map((e) => e.path), ['tpk-loader.js', 'index.html', 'docs/a.html']);
  const a = out.find((e) => e.path === 'docs/a.html').text;
  assert.ok(a.includes('var TPK=["docs/a.html","../"]') && a.includes('src="../tpk-loader.js"') && a.includes('<title>A &amp; B</title>'));
  assert.ok(a.length < 800 && !a.includes('parseTpk'));
  assert.doesNotThrow(() => new vm.Script(out[0].text));
  // 单页站点保持内联入口
  assert.deepEqual((await renderEntries(template, files.slice(0, 1), [['g0.tpk', 1]])).map((e) => e.path), ['index.html']);
});

test('渲染段按需剥离：模块图 / 运行时映射的判定，八种组合均为合法脚本', async () => {
  const { usesModules, usesScripts } = await import('../packages/core/src/assemble.mjs');
  const f = (path, text) => ({ path, bytes: enc.encode(text) });
  assert.equal(usesModules([f('index.html', '<p>hi</p>'), f('a.css', 'x{}')]), false);
  assert.equal(usesModules([f('js/site.js', 'document.title = "x"')]), false);
  assert.equal(usesModules([f('index.html', '<script type="module" src="a.js"></script>')]), true);
  assert.equal(usesModules([f('a.js', 'const B=()=>import(`./b.js`)')]), true);
  assert.equal(usesModules([f('a.js', 'import{x}from"./b.js";')]), true);
  assert.equal(usesModules([f('a.js', 'export default 1')]), true);
  assert.equal(usesModules([f('a.mjs', '1')]), true);
  assert.equal(usesScripts([f('index.html', '<p>纯静态</p>'), f('a.css', 'x{}')]), false);
  assert.equal(usesScripts([f('index.html', '<script>1</script>')]), true);
  assert.equal(usesScripts([f('index.html', '<p></p>'), f('a.js', '1')]), true);
  for (const worker of [false, true]) for (const modules of [false, true]) for (const runtime of [false, true]) {
    const js = renderBootJs(template, [], { worker, modules, runtime });
    assert.ok(!/TPK_(WORKER|MOD|RT)/.test(js), 'markers left');
    assert.equal(js.includes('importMap[\'tpk:\''), modules);
    assert.equal(js.includes('XMLHttpRequest.prototype.open'), runtime);
    assert.doesNotThrow(() => new vm.Script(js), `${worker}/${modules}/${runtime}`);
  }
});

test('站点自带 CSP：有 meta 时保留扣下 / 放宽插回段，没有则剥离；均为合法脚本', () => {
  const csp = [
    { path: 'index.html', bytes: enc.encode(`<meta http-equiv="Content-Security-Policy" content="default-src 'self'"><title>t</title><script src="a.js"></script>`) },
    { path: 'a.js', bytes: enc.encode('1') },
  ];
  const on = renderBootJs(template, csp), off = renderBootJs(template, site('1'));
  assert.ok(on.includes('content-security-policy') && !on.includes('TPK_CSP'));
  assert.ok(!off.includes('content-security-policy') && !off.includes('TPK_CSP'));
  for (const js of [on, off]) assert.doesNotThrow(() => new vm.Script(js));
});
