import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pruneUnreferenced } from '../packages/core/src/prune.mjs';

const enc = new TextEncoder();
const f = (path, text) => ({ path, bytes: enc.encode(text) });

test('未引用的 README / 孤儿图片 / 源码目录被剔除；引用链完整保留', () => {
  const site = [
    f('index.html', `<html><head><link rel=stylesheet href="css/a.css"><script type=module src="js/app.js"></script></head>
      <body><img src="img/used.png"><img srcset="img/s.png 1x, img/l.png 2x"><a href="page2.html">p2</a></body></html>`),
    f('page2.html', '<html><body><img src="img/p2.png"></body></html>'),
    f('css/a.css', '@import "b.css"; .x{background:url("../img/bg.svg")}'),
    f('css/b.css', 'h1{color:red}'),
    f('js/app.js', `import './lib/u.js'; fetch('data.json'); const w = new Worker('tool.worker.js'); const u = new URL('wasm/esbuild.wasm', import.meta.url);`),
    f('js/lib/u.js', "export const x = fetch('../near.json');"),
    f('js/near.json', '{"a":1}'),
    f('data.json', '{"v":1}'),
    f('tool.worker.js', 'self.onmessage=()=>{}'),
    f('wasm/esbuild.wasm', 'wasm-bytes'),
    f('img/used.png', 'png'), f('img/s.png', 'png'), f('img/l.png', 'png'), f('img/p2.png', 'png'), f('img/bg.svg', '<svg/>'),
    // 以下应被剔除
    f('README.md', '# readme'), f('img/orphan.png', 'png'), f('design/copy.txt', '文案'), f('src/App.tsx', 'export 1'),
  ];
  const { kept, dropped } = pruneUnreferenced(site);
  const keptPaths = kept.map((x) => x.path);
  for (const must of ['index.html', 'page2.html', 'css/a.css', 'css/b.css', 'js/app.js', 'js/lib/u.js', 'js/near.json', 'data.json', 'tool.worker.js', 'wasm/esbuild.wasm', 'img/used.png', 'img/s.png', 'img/l.png', 'img/p2.png', 'img/bg.svg']) {
    assert.ok(keptPaths.includes(must), `应保留 ${must}`);
  }
  for (const gone of ['README.md', 'img/orphan.png', 'design/copy.txt', 'src/App.tsx']) {
    assert.ok(dropped.some((d) => d.path === gone), `应剔除 ${gone}`);
  }
});

test('约定文件（favicon/robots）无引用也保留；外链不算引用', () => {
  const site = [
    f('index.html', '<a href="https://example.com/x.png">ext</a><a href="missing.png">不存在</a>'),
    f('favicon.ico', 'ico'), f('robots.txt', 'txt'),
  ];
  const { kept, dropped } = pruneUnreferenced(site);
  assert.ok(kept.some((x) => x.path === 'favicon.ico'));
  assert.ok(kept.some((x) => x.path === 'robots.txt'));
  assert.equal(dropped.length, 0); // 不存在的目标不会生成条目
});

test('无 html 根时全剔除（防呆：pack 会在更早处拦住无 index 的输入）', () => {
  const { kept } = pruneUnreferenced([f('a.js', 'x'), f('README.md', 'y')]);
  assert.equal(kept.length, 0);
});
