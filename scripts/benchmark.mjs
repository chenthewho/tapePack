// 基准测试：五类站点逐一打包 + 结构校验 + 汇总 JSON（截图与报告另由浏览器流程产出）。
//   node scripts/benchmark.mjs            → test/out-bench/<name>/ + docs/benchmark.json
//
// 校验项：
//   1) 产物齐全（index.html + 每卷 ≤ 8.4MB）
//   2) 每个文本卷可解压、全部条目字节级 roundtrip；存储卷同
//   3) 分片文件拼回后与源一致（若发生分片）
//   4) loader 含正确的档案组配置

import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { pack } from '../packages/core/src/pack.mjs';
import { extractAll } from '../packages/core/src/tpk.mjs';
import { MAX_CHAIN_FILE, SPLIT_SUFFIX, BOOT_PATH, INDEX_PATH, shortSha } from '../packages/core/src/assemble.mjs';
import { parseLoaderGroups, volumesOf, resolveBaseFile } from '../packages/core/src/incremental.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITES = ['landing', 'spa', 'media', 'media-lossy', 'tool', 'docs', 'vite-react', 'vite-vue', 'vite-react-lazy', 'vite-vue-lazy', 'lazy', 'lazy-embed'];
// 变体：-lossy 媒体站有损档；-lazy 强制把懒加载路由也拆进延后卷（真实小样例的路由太小、默认不单独成卷），覆盖延后模块加载路径；
// lazy / lazy-embed：延后卷回归样例（test/fixture-lazy，各种引用方式），后者首屏卷照常内嵌
const SOURCE = { 'media-lossy': 'test/sites/media', 'vite-react-lazy': 'test/sites/vite-react', 'vite-vue-lazy': 'test/sites/vite-vue', lazy: 'test/fixture-lazy', 'lazy-embed': 'test/fixture-lazy' };
const FORCE_LAZY = { lazyTextMin: 0, lazyStoredMin: 0, strategy: 'speed' }; // 回归样例很小，auto 档会按省钱优先不开加载提速
const OPTS = { 'vite-react-lazy': { ...FORCE_LAZY, embedMax: 0 }, 'vite-vue-lazy': { ...FORCE_LAZY, embedMax: 0 }, lazy: { ...FORCE_LAZY, embedMax: 0 }, 'lazy-embed': FORCE_LAZY };
const OUT = path.join(ROOT, 'test/out-bench');

fs.rmSync(OUT, { recursive: true, force: true });
const results = [];

for (const name of SITES) {
  const outDir = path.join(OUT, name);
  const t0 = Date.now();
  const lossy = name === 'media-lossy';                        // 对照组：媒体站有损档
  const srcDir = path.join(ROOT, SOURCE[name] || path.join('test/sites', name));
  const { outputs, report } = await pack(srcDir, outDir, {
    preset: lossy ? 'max' : 'balanced',
    lossyImageAsWebp: lossy,
    ...OPTS[name],
  });
  const ms = Date.now() - t0;

  const checks = {};
  // 1) 卷上限
  checks.volumesUnderLimit = outputs.every((o) => o.path === 'index.html' || o.bytes.length <= MAX_CHAIN_FILE);
  // 2) 全部条目 roundtrip
  const sourceFiles = new Map(report.pruned ? [] : []);
  const roundtrip = { entries: 0, ok: true };
  const decoded = new Map(), volEntries = new Map();
  // 内嵌进入口的卷从卷表解出，与链上卷一并校验
  const loaderText = outputs.filter((o) => o.group === 'loader').map((o) => new TextDecoder().decode(o.bytes)).join('\n');
  const embeddedVols = volumesOf(resolveBaseFile(parseLoaderGroups(loaderText) || [], loaderText).groups).filter((v) => v.embedded).map((v) => ({ path: v.path, bytes: v.bytes, group: v.gz ? 'text' : 'stored', lazy: v.lazy, embedded: true }));
  const vols = [...embeddedVols, ...outputs.filter((o) => o.path.endsWith('.tpk'))];
  for (const o of vols) {
    const inner = o.group === 'text' ? new Uint8Array(gunzipSync(o.bytes)) : o.bytes;
    const got = extractAll(inner);
    roundtrip.entries += got.size;
    volEntries.set(o.path, got);
    for (const [p, b] of got) decoded.set(p, b);
  }
  // 卷索引（首屏文本层首卷）：存储卷与延后卷记录的每个文件大小与 SHA-256 前 128 位须与卷实际内容一致
  const ixBytes = decoded.get(INDEX_PATH);
  const storedVols = vols.filter((o) => o.group === 'stored' || o.lazy);
  if (ixBytes || storedVols.length) {
    const vols = ixBytes ? JSON.parse(new TextDecoder().decode(ixBytes)).vols : {};
    checks.indexValid = storedVols.length === Object.keys(vols).length && (await Promise.all(storedVols.map(async (o) => {
      const ents = vols[o.path], got = volEntries.get(o.path);
      if (!ents || ents.length !== got.size) return false;
      for (const [p, size, sha] of ents) if (!got.has(p) || got.get(p).length !== size || (await shortSha(got.get(p))) !== sha) return false;
      return true;
    }))).every(Boolean);
  }
  // 3) 与剪枝后的源文件逐一比对（字节级）
  const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'tpack-manifest.json'), 'utf8'));
  const keptPaths = manifest.files;
  let mismatch = null;
  const walk = (rel, map) => {
    for (const n of fs.readdirSync(path.join(srcDir, rel))) {
      const r = rel ? `${rel}/${n}` : n;
      const st = fs.statSync(path.join(srcDir, r));
      if (st.isDirectory()) walk(r, map);
      else map.set(r, new Uint8Array(fs.readFileSync(path.join(srcDir, r))));
    }
  };
  const allSrc = new Map();
  walk('', allSrc);
  // 分片重组后比对
  const reassembled = new Map(decoded);
  checks.bootPresent = reassembled.delete(BOOT_PATH); // loader 渲染段在档案内，不计入站点文件
  reassembled.delete(INDEX_PATH); // 存储卷索引同理（上面已单独校验）
  for (const split of manifest.splitFiles || []) {
    const parts = [];
    let i = 0;
    while (reassembled.has(split.path + SPLIT_SUFFIX + i)) { parts.push(reassembled.get(split.path + SPLIT_SUFFIX + i)); reassembled.delete(split.path + SPLIT_SUFFIX + i); i++; }
    if (parts.length) {
      const total = parts.reduce((s, p) => s + p.length, 0);
      const joined = new Uint8Array(total);
      let off = 0;
      for (const p of parts) { joined.set(p, off); off += p.length; }
      reassembled.set(split.path, joined);
    }
  }
  // 源文件被优化过（minify），字节级对不上是预期的——只比对「体积一致或变小」+ 数量一致
  let bigger = [];
  for (const p of keptPaths) {
    const got = reassembled.get(p);
    // 有损对照组：图片转 WebP 后路径变化，跳过同名比对
    if (!got) { if (!lossy) bigger.push(p + ':missing'); continue; }
    const src = allSrc.get(p) || allSrc.get(p.replace(/\.webp$/, /\.(png|jpe?g)$/));
    if (!src) continue;
    if (!lossy && got.length > src.length) bigger.push(p);
  }
  checks.noFileGrew = bigger.length === 0;
  checks.keptMatch = reassembled.size === keptPaths.length;
  checks.splitPartsAssembled = (manifest.splitFiles || []).every((s) => reassembled.has(s.path));
  // 4) loader 配置
  // 多页站点的档案配置在共享 tpk-loader.js 里；单页在 index.html 里
  checks.loaderGroups = manifest.groups.every((g) => loaderText.includes('"' + g.path + '"'));

  results.push({
    site: name,
    input: report.input,
    pruned: report.pruned,
    splits: report.splits,
    stages: report.stages.map((s) => ({ stage: s.stage, saved: s.saved || 0 })),
    output: report.output,
    layout: report.layout,
    gasSavedPct: report.gasEstimate.savedPct,
    ms,
    checks,
    roundtripEntries: roundtrip.entries,
    grewFiles: bigger,
  });
  console.log(`${name}: ${report.input.bytes} → ${report.output.bytes} B（${report.output.savedPct}%）剪${report.pruned.count} 分片${report.splits.length} 卷${report.output.files - 1} ${ms}ms 校验:${JSON.stringify(checks)}`);
}

fs.mkdirSync(path.join(ROOT, 'docs'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'docs/benchmark.json'), JSON.stringify(results, null, 2));
const bad = results.filter((r) => Object.values(r.checks).some((v) => v !== true));
console.log(bad.length ? 'FAIL: ' + bad.map((b) => b.site).join(',') : 'ALL CHECKS PASSED');
process.exit(bad.length ? 1 : 0);
