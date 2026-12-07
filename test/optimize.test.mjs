// L1 优化：WebP 重编码（文件头判断 + 无损像素不变 + 动图跳过）与 JS 打包取舍（多入口 / 共享模块时只压缩）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { webpInfo } from '../packages/core/src/webp-meta.mjs';
import { optimizeSite } from '../packages/core/src/optimize.mjs';

const enc = new TextEncoder(), dec = new TextDecoder();

// 有渐变和透明边的图：不是最优编码（effort 0），重编码有余量
async function sampleWebp(opts) {
  const w = 96, h = 64, px = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    px[i] = x * 2; px[i + 1] = y * 3; px[i + 2] = (x * y) & 255; px[i + 3] = x < 8 ? 0 : 255;
  }
  return new Uint8Array(await sharp(px, { raw: { width: w, height: h, channels: 4 } }).webp(opts).toBuffer());
}
const visible = async (b) => {
  const px = await sharp(b).ensureAlpha().raw().toBuffer();
  for (let i = 0; i < px.length; i += 4) if (px[i + 3] === 0) px[i] = px[i + 1] = px[i + 2] = 0;
  return px;
};

function site(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tpk-opt-'));
  for (const [p, s] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); fs.writeFileSync(path.join(dir, p), s); }
  return { dir, map: new Map(Object.entries(files).map(([p, s]) => [p, typeof s === 'string' ? enc.encode(s) : s])) };
}

test('webpInfo：无损 / 有损 / 扩展格式 / 非 WebP', async () => {
  assert.deepEqual(webpInfo(await sampleWebp({ lossless: true })), { animated: false, lossless: true, icc: false, exif: false });
  assert.equal(webpInfo(await sampleWebp({ quality: 50, alphaQuality: 100 })).lossless, false);
  assert.equal(webpInfo(new Uint8Array(40)), null);
  // 动图：VP8X 标志位 0x02
  const anim = new Uint8Array(await sampleWebp({ lossless: true }));
  const vp8x = new Uint8Array([...enc.encode('RIFF'), 0, 0, 0, 0, ...enc.encode('WEBPVP8X'), 10, 0, 0, 0, 0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(webpInfo(vp8x).animated, true);
  assert.equal(webpInfo(anim).animated, false);
});

test('无损 WebP 重编码：变小、可见像素逐个不变；有损原图在默认档不动', async () => {
  const lossless = await sampleWebp({ lossless: true, effort: 0 });
  const lossy = await sampleWebp({ quality: 90, effort: 0 });
  const { dir, map } = site({ 'index.html': '<img src="a.webp"><img src="b.webp">', 'a.webp': lossless, 'b.webp': lossy });
  const { stages } = await optimizeSite(map, { rootDir: dir });
  assert.ok(map.get('a.webp').length < lossless.length, 'lossless webp shrinks');
  assert.deepEqual(await visible(map.get('a.webp')), await visible(lossless));
  assert.equal(map.get('b.webp'), lossy, 'lossy source untouched in balanced');
  assert.ok(stages.find((s) => s.stage === 'image').saved > 0);
});

test('max 档：有损 WebP 也重编码（不改名）', async () => {
  const lossy = await sampleWebp({ quality: 100, effort: 0 });
  const { dir, map } = site({ 'index.html': '<img src="b.webp">', 'b.webp': lossy });
  await optimizeSite(map, { rootDir: dir, preset: 'max' });
  assert.ok(map.has('b.webp') && map.get('b.webp').length < lossy.length);
});

test('JS：单入口照常打包；一页多入口 / 入口共享模块时只压缩不打包，中文不转义', async () => {
  const shared = "export const state = { n: 0 }; export const label = '中文标签';\n";
  // 单入口：打包（依赖被吸进入口）
  let s = site({ 'index.html': '<script type="module" src="./main.js"></script>', 'main.js': "import { label } from './lib.js';\nconsole.log(label);\n", 'lib.js': shared });
  let r = await optimizeSite(s.map, { rootDir: s.dir });
  assert.match(dec.decode(s.map.get('main.js')), /中文标签/, 'bundled + utf8');
  assert.ok(!r.stages.some((x) => x.skipped));
  // 一页两个入口：不打包
  s = site({ 'index.html': '<script type="module" src="./a.js"></script><script type="module" src="./b.js"></script>',
    'a.js': "import { state } from './lib.js';\nstate.n++;\n", 'b.js': "import { state } from './lib.js';\nconsole.log(state.n);\n", 'lib.js': shared });
  r = await optimizeSite(s.map, { rootDir: s.dir });
  assert.match(dec.decode(s.map.get('a.js')), /from".\/lib.js"/, 'import kept');
  assert.equal(r.stages.find((x) => x.stage === 'js-bundle')?.skipped, 'multi-entry-page');
  assert.match(dec.decode(s.map.get('lib.js')), /中文标签/, 'minified + utf8');
  // 两个页面各一个入口、共享模块：不打包
  s = site({ 'index.html': '<script type="module" src="./a.js"></script>', 'p2.html': '<script type="module" src="./b.js"></script>',
    'a.js': "import { state } from './lib.js';\nstate.n++;\n", 'b.js': "import { state } from './lib.js';\nconsole.log(state.n);\n", 'lib.js': shared });
  r = await optimizeSite(s.map, { rootDir: s.dir });
  assert.equal(r.stages.find((x) => x.stage === 'js-bundle')?.skipped, 'shared-modules');
});

test('被哈希固定的文件（SRI，含 JS 里动态设的 integrity）保持原字节，其余照常压缩', async () => {
  const { createHash } = await import('node:crypto');
  const { pinnedFiles } = await import('../packages/core/src/sri.mjs');
  const runtime = '/* runtime */\nexport const  value  =  1 ;\n';
  const h = (alg, s) => alg + '-' + createHash(alg).update(s).digest('base64');
  const boot = `const list = [{ path: 'runtime.js', integrity: '${h('sha384', runtime)}' }];\nconsole.log(  list  );\n`;
  const html = `<script src="boot.js" integrity="${h('sha256', boot)}"></script><script src="other.js"></script>`;
  const other = 'console.log(  "other"  );\n';
  const digest = (alg, b) => createHash(alg).update(b).digest('base64');
  const pins = await pinnedFiles(Object.entries({ 'index.html': html, 'boot.js': boot, 'runtime.js': runtime, 'other.js': other }).map(([p, s]) => [p, enc.encode(s)]), digest);
  assert.deepEqual([...pins].sort(), ['boot.js', 'runtime.js']);
  const s = site({ 'index.html': html, 'boot.js': boot, 'runtime.js': runtime, 'other.js': other });
  const r = await optimizeSite(s.map, { rootDir: s.dir });
  assert.equal(dec.decode(s.map.get('boot.js')), boot);
  assert.equal(dec.decode(s.map.get('runtime.js')), runtime);
  assert.notEqual(dec.decode(s.map.get('other.js')), other, 'unpinned file still minified');
  assert.deepEqual(r.stages.find((x) => x.stage === 'pinned').files.sort(), ['boot.js', 'runtime.js']);
});

test('minifyHtml：注释里写的 <script> 示例不吞掉后面的真脚本；脚本里的 <!-- 不当注释', async () => {
  const { minifyHtml } = await import('../packages/core/src/text-min.mjs');
  const html = '<head>\n  <!-- 只读 <script type="application/json" id="tape-…"> 节点 -->\n  <script type="application/json" id="tape-ads">{"a":1}</script>\n'
    + '  <script>var s = "<!-- not a comment -->";</script>\n  <!--[if IE]><p>ie</p><![endif]-->\n</head>';
  const out = minifyHtml(html);
  assert.match(out, /<script type="application\/json" id="tape-ads">\{"a":1\}<\/script>/);
  assert.match(out, /var s = "<!-- not a comment -->";/);
  assert.match(out, /<!--\[if IE\]>/);
  assert.doesNotMatch(out, /只读/);
});
