import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { renderLoaderHtml, usesWorker } from '../packages/core/src/assemble.mjs';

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

test('loader：无 Worker 站点剥离垫片，有则保留；两种形态均为合法脚本', () => {
  const plain = renderLoaderHtml(template, site('console.log(1)'), [['g0.tpk', 1]]);
  const worker = renderLoaderHtml(template, site("new Worker(new URL('./w.js', import.meta.url))"), [['g0.tpk', 1]]);
  assert.ok(!plain.includes('workerShim') && !plain.includes('TPK_WORKER'));
  assert.ok(worker.includes('workerShim') && !worker.includes('TPK_WORKER'));
  assert.ok(worker.length - plain.length > 1000);
  for (const h of [plain, worker]) assert.doesNotThrow(() => new vm.Script(script(h)));
});

test('loader：opts.worker 可强制覆盖自动判断', () => {
  assert.ok(renderLoaderHtml(template, site('1'), [['g0.tpk', 1]], { worker: true }).includes('workerShim'));
  assert.ok(!renderLoaderHtml(template, site('new Worker("w.js")'), [['g0.tpk', 1]], { worker: false }).includes('workerShim'));
});
