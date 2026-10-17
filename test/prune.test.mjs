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
