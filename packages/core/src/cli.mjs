// tapepack CLI：pack / estimate / plan / inspect / diff
// 用法：
//   node cli.mjs pack <siteDir> <outDir> [--preset balanced|fast|max] [--single] [--base-dir <上次产物> | --base <站点名>]
//                [--strategy auto|speed|gas]  加载策略：auto 按多花的 gas 占比为每个站点自动选（缺省）/ speed 加载优先 / gas 省钱优先
//                [--no-lazy]  不分延后卷（首屏等全部档案）  [--no-embed]  首屏档案不内嵌进入口（多读一次链、省一点 gas）
//   node cli.mjs estimate <dir> [--chain all|bnb,xlayer,base] [--native-usd bnb=600,base=3500]
//   node cli.mjs plan <outDir> --container 0x...
//   node cli.mjs inspect <链上名字|容器地址>
//   node cli.mjs diff <outDir> --site <链上名字|容器地址>
//   node cli.mjs serve-deploy <outDir> [--port 8130]   # 本机 http 打开部署页（钱包不注入 file://）

import fs from 'node:fs';
import path from 'node:path';
import { pack, readSite, baseFromDir, outputsFromDir } from './pack.mjs';
import { estimateReport, compareChains } from './estimate.mjs';
import { buildDeployPlan, planToJson } from './deploy-plan.mjs';
import { CHAINS, chainByKey } from './chains.mjs';
import { inspectSite, diffSite } from './chain-read.mjs';
import { generateDeployPage } from './deploy-page.mjs';
import { deployWithKey } from './deploy-exec.mjs';

const [cmd, a, b] = process.argv.slice(2);
const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

// 产物目录 → 上链文件（以 tpack-manifest.json 为准，不含 deploy.html 等工具文件）
const dirFiles = (dir) => outputsFromDir(dir);

if (cmd === 'pack' && a && b) {
  const preset = arg('--preset') || 'balanced';
  // 增量基准：--base-dir 上次的产物目录，或 --base 链上站点名（读链上现有档案）。须在 pack 清空输出目录前读入
  let base = null;
  if (arg('--base-dir')) base = baseFromDir(arg('--base-dir'));
  else if (arg('--base')) {
    const { chainContext, chainKeyOf, resolveContainer, fetchBase } = await import('./onchain.mjs');
    const ctx = chainContext(chainKeyOf(arg('--base')));
    base = await fetchBase(ctx, (await resolveContainer(ctx, arg('--base'))).container);
    if (!base) console.error('链上没有可增量的 TapePack 档案，按整体打包');
  }
  const { report } = await pack(a, b, {
    base,
    preset,
    single: process.argv.includes('--single'),
    lossyImageAsWebp: process.argv.includes('--lossy-webp'),
    minifyLoader: !process.argv.includes('--dev-loader'),
    prune: !process.argv.includes('--no-prune'),
    splitThreshold: arg('--split-threshold') ? Number(arg('--split-threshold')) : undefined,
    strategy: arg('--strategy') || 'auto',
    lazy: process.argv.includes('--no-lazy') ? false : undefined,
    embedMax: process.argv.includes('--no-embed') ? 0 : undefined,
  });
  console.log(JSON.stringify(report, null, 2));
} else if (cmd === 'estimate' && a) {
  const packed = fs.existsSync(path.join(a, 'tpack-manifest.json'));
  const files = packed ? dirFiles(a).filter((o) => !o.keep) : readSite(a); // 增量保留卷链上已有，不计费用
  const chainArg = arg('--chain') || 'all';
  const keys = chainArg === 'all' ? CHAINS.map((c) => c.key) : chainArg.split(',').map((s) => s.trim());
  const chains = keys.map((k) => CHAINS.find((c) => c.key === k)).filter(Boolean);
  if (!chains.length) throw new Error('unknown chain: ' + chainArg);
  const nativeUsd = {};
  const usdArg = arg('--native-usd');
  if (usdArg) for (const kv of usdArg.split(',')) { const [k, v] = kv.split('='); nativeUsd[k.trim()] = Number(v); }
  // 用真实 calldata 精确计 L2 的 L1 数据费（临时容器地址，仅用于编码）
  const callDatas = buildDeployPlan(files, '0x0000000000000000000000000000000000000001').calls.map((c) => c.data);
  const rows = await compareChains(files, { chains, nativeUsd, callDatas });
  console.log(JSON.stringify({ dir: a, mode: packed ? 'tapepack-output' : 'source-site', inputBytes: files.reduce((s, f) => s + f.bytes.length, 0), chains: rows }, null, 2));
} else if (cmd === 'plan' && a) {
  const container = arg('--container');
  if (!container) throw new Error('--container required');
  const outputs = dirFiles(a);
  const plan = buildDeployPlan(outputs, container, { fallback: 'index.html', registry: chainByKey(arg('--chain') || 'xlayer').registry });
  console.log(JSON.stringify(planToJson(plan, { outDir: a, container })));
} else if (cmd === 'inspect' && a) {
  console.log(JSON.stringify(await inspectSite(a, { fresh: process.argv.includes('--fresh') }), null, 2));
} else if (cmd === 'diff' && a) {
  const site = arg('--site');
  if (!site) throw new Error('--site required');
  const outputs = dirFiles(a);
  const d = await diffSite(outputs, site, { fallback: '/index.html' });
  console.log(JSON.stringify({
    site: d.site,
    summary: {
      same: d.same.length, changed: d.changed.length, added: d.added.length, removed: d.removed.length,
      updateBytes: d.updateBytes, fullBytes: d.fullBytes,
      updateGas: d.planGas.gasTotal,
    },
    detail: { changed: d.changed, added: d.added, removed: d.removed },
    planCalls: d.plan.calls.map((c) => ({ op: c.op, path: c.path })),
  }, null, 2));
} else if (cmd === 'deploy-page' && a) {
  const r = generateDeployPage(a, {
    container: arg('--container') || '',
    chainKey: arg('--chain') || 'xlayer',
    siteName: arg('--site') || '',
  });
  console.log(JSON.stringify(r));
} else if (cmd === 'serve-deploy' && a) {
  // 钱包扩展默认不注入 file:// 页面 → 本机 http 提供 deploy.html（仅监听 127.0.0.1）
  const page = path.join(a, 'deploy.html');
  if (!fs.existsSync(page)) throw new Error(`no deploy.html in ${a} (run deploy-page first)`);
  const http = await import('node:http');
  const port = Number(arg('--port') || 8130);
  http.createServer((req, res) => {
    if (req.url !== '/' && !req.url.startsWith('/deploy.html')) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(fs.readFileSync(page));
  }).listen(port, '127.0.0.1', () => console.log(`deploy page: http://localhost:${port}/`));
} else if (cmd === 'deploy' && a) {
  const container = arg('--container');
  if (!container) throw new Error('--container required');
  const keyRef = arg('--key') || 'env:TAPEPACK_PRIVATE_KEY';
  const privateKey = keyRef.startsWith('env:') ? process.env[keyRef.slice(4)] : keyRef;
  if (!privateKey) throw new Error(`private key not found (${keyRef})`);
  const outputs = dirFiles(a);
  const r = await deployWithKey(outputs, {
    container,
    chainKey: arg('--chain') || 'xlayer',
    privateKey,
    rpcUrl: arg('--rpc'),
    onProgress: (x) => console.error(JSON.stringify(x)),
  });
  console.log(JSON.stringify(r, null, 2));
} else {
  console.log('usage: cli.mjs pack|estimate|plan|inspect|diff|deploy-page|serve-deploy|deploy ...');
}
