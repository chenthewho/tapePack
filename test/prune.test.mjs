import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync, gunzipSync } from 'node:zlib';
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

test('动态路径：模板字符串 ${…} 当通配符、拼接用的文件名后缀片段 → 匹配的文件都保留（宁多留）', () => {
  const site = [
    f('index.html', '<html><head><script type="module" src="shared.js"></script></head><body></body></html>'),
    // 1.2.346 实例：整段 HTML 写在模板字符串里，图片地址按主题名拼出来
    f('shared.js', "import './lang.js'; export const img = (base, design) => `<img src=\"${base}/${design}-1536.webp\" srcset=\"${base}/${design}-768.webp 768w, ${base}/${design}-1536.webp 1536w\">`; export const plain = `icons/logo.svg`;"),
    f('lang.js', "export const load = (l) => fetch('i18n/' + l + '.json');"),
    f('ui/assets/warm-1536.webp', 'x'), f('ui/assets/warm-768.webp', 'x'), f('ui/assets/neon-1536.webp', 'x'),
    f('ui/assets/warm-320.png', 'x'),             // 模板没提到的尺寸 / 格式 → 剪
    f('icons/logo.svg', '<svg/>'),                  // 无 ${} 的模板字符串照常解析
    f('i18n/zh.json', '{}'), f('i18n/en.json', '{}'), // fetch('i18n/' + l + '.json') 的后缀片段 '.json'
    f('README.md', '# x'),
    f('orphan.js', 'export {}'),                     // 没人引用 → 剪
  ];
  const { dropped } = pruneUnreferenced(site);
  assert.deepEqual(dropped.map((d) => d.path).sort(), ['README.md', 'orphan.js', 'ui/assets/warm-320.png']);
});

test('动态路径不过度放宽：没有扩展名的模板片段（${url}、${dir}/${name}）不当通配符', () => {
  const site = [
    f('index.html', '<script>const go = (u, d, n) => fetch(`${u}`) || fetch(`${d}/${n}`);</script>'),
    f('img/a.png', 'x'), f('data/b.json', '{}'),
  ];
  assert.deepEqual(pruneUnreferenced(site).dropped.map((d) => d.path).sort(), ['data/b.json', 'img/a.png']);
});

// 自带加载器的站点（如 12123.30.tape）：index 内联 JSON 指向 gzip 清单，清单列出 gzip 代码，代码里再引用资源
const gz = (path, text) => ({ path, bytes: new Uint8Array(gzipSync(text)) });
const gameSite = () => [
  f('index.html', `<html><body><script id="rel" type="application/json">{"manifest":{"path":"data/release.ab12cd34.json.gz.bin"}}</script><script type="module" src="./runtime/loader.js"></script></body></html>`),
  f('runtime/loader.js', 'const m = JSON.parse(document.getElementById("rel").textContent); fetch(m.manifest.path);'),
  gz('data/release.ab12cd34.json.gz.bin', JSON.stringify({ modules: { 'modules/app.js': { path: 'code/app.11aa22bb.js.gz.bin' } }, assets: { knight: { path: 'media/models/knight.33cc44dd.glb.gz.bin' } } })),
  gz('code/app.11aa22bb.js.gz.bin', "const music = new Audio('media/music/battle.55ee66ff.mp3');"),
  { path: 'media/models/knight.33cc44dd.glb.gz.bin', bytes: new Uint8Array(gzipSync(new Uint8Array([0, 1, 2, 3, 0, 0]))) },
  f('media/music/battle.55ee66ff.mp3', 'ID3...'),
  gz('code/app.99ff88ee.js.gz.bin', 'old build'), // 上一版留下的旧文件：清单里没有
];

test('gzip 压缩的清单与代码：解压后扫描引用，旧版本文件照常剔除', () => {
  const r = pruneUnreferenced(gameSite(), { gunzip: (b) => gunzipSync(b) });
  assert.deepEqual(r.dropped.map((d) => d.path), ['code/app.99ff88ee.js.gz.bin']);
  assert.equal(r.suspect, false);
});

test('不给解压函数时 gzip 里的引用扫不到：剪掉大半运行时资源会标成可疑', () => {
  const site = gameSite();
  // 再放 8 个只在 gzip 清单里出现的大模块，模拟真实站点的体量
  for (let i = 0; i < 8; i++) site.push(f(`code/mod${i}.0011223${i}.js.gz.bin`, 'x'.repeat(2000)));
  const r = pruneUnreferenced(site);
  assert.ok(r.dropped.some((d) => d.path === 'code/app.11aa22bb.js.gz.bin'));
  assert.equal(r.suspect, true);
});

test('JSON / webmanifest 里的路径算引用', () => {
  const site = [
    f('index.html', '<html><head><link rel="manifest" href="install/app.webmanifest"></head><script>fetch("data/routes.json")</script></html>'),
    f('install/app.webmanifest', '{"icons":[{"src":"../media/app-512.png","sizes":"512x512"}]}'),
    f('data/routes.json', '{"home":{"view":"views/home.js"}}'),
    f('views/home.js', 'export default 1'),
    f('media/app-512.png', 'png'),
    f('media/unused.png', 'png'),
  ];
  assert.deepEqual(pruneUnreferenced(site).dropped.map((d) => d.path), ['media/unused.png']);
});

test('可疑判定不误伤：剪掉的是文档 / 源稿，或运行时资源不足 8 个', () => {
  const docs = [f('index.html', '<html></html>'), ...Array.from({ length: 12 }, (_, i) => f(`notes/n${i}.md`, 'x'.repeat(5000)))];
  assert.equal(pruneUnreferenced(docs).suspect, false);
  const fewBig = [f('index.html', '<html></html>'), f('js/big-data.js', 'x'.repeat(80000)), f('js/a.js', 'a'), f('js/b.js', 'b')];
  assert.equal(pruneUnreferenced(fewBig).suspect, false);
});

