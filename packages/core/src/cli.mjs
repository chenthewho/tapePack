#!/usr/bin/env node
// tapepack CLI：pack / estimate / plan / inspect / diff / deploy / refund
// 用法：
//   tapepack pack <siteDir> <outDir> [--preset balanced|fast|max] [--single] [--base-dir <上次产物> | --base <站点名>]
//                [--strategy auto|speed|gas]  加载策略：auto 按多花的 gas 占比为每个站点自动选（缺省）/ speed 加载优先 / gas 省钱优先
//                [--no-lazy]  不分延后卷（首屏等全部档案）  [--no-embed]  首屏档案不内嵌进入口（多读一次链、省一点 gas）
//   tapepack estimate <dir> [--chain all|bnb,xlayer,base] [--native-usd bnb=600,base=3500]
//   tapepack deploy <siteDir> --site <站点名> [--dry-run 只报价] [--no-open] [--out <产物目录>] [--incremental | --full] [--remove-leftovers]
//                [--preset ...] [--strategy ...] [--chain <链>（站点用容器地址时必填）] [--rpc <url>]
//                [--key env:<变量名> [--yes]]  CI 等无浏览器环境：用本地私钥代替浏览器授权
//       打包（链上已有档案时增量 / 整体两种方案都报价，可选；--incremental / --full 直接指定）→ 比对 → 报价（链上费用 + 服务费）→ 给出临时钱包地址、打开浏览器授权页，
//       持有人在钱包里确认充值与授权 → 拿到授权后临时钱包上传、写完退款
//   tapepack sites <钱包地址> [--chain xlayer,bnb,base]   # 这个地址持有的站点（不记得站点名时查）
//   tapepack refund --chain <链> [--to 0x...]   # 退回上次中断留在临时钱包的余额
//   tapepack plan <outDir> --container 0x... [--chain xlayer] [--src <源站点目录>]
//   tapepack inspect <链上名字|容器地址>
//   tapepack diff <outDir> --site <链上名字|容器地址> [--src <源站点目录>]
//   tapepack deploy-page <outDir> [--container 0x...] [--chain xlayer] [--site 名字] [--src <源站点目录>]
//   tapepack serve-deploy <outDir> [--port 8130]   # 本机 http 打开部署页（钱包不注入 file://）
// plan / diff / deploy-page 给了 --src 时附带服务费（与 deploy、网页版同一标准），自行发送 calldata 时请一并支付。

import fs from 'node:fs';
import path from 'node:path';
import { pack, readSite, baseFromDir, outputsFromDir } from './pack.mjs';
import { estimateReport, compareChains } from './estimate.mjs';
import { buildDeployPlan, planToJson } from './deploy-plan.mjs';
import { CHAINS, chainByKey, chainById } from './chains.mjs';
import { inspectSite, diffSite } from './chain-read.mjs';
import { generateDeployPage } from './deploy-page.mjs';

// 出错只打一行原因（TAPEPACK_DEBUG=1 时打完整堆栈）
process.on('uncaughtException', (e) => {
  console.error('错误：' + (process.env.TAPEPACK_DEBUG ? e?.stack : e?.message || e));
  process.exit(1);
});

const [cmd, a, b] = process.argv.slice(2);
const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const flag = (name) => process.argv.includes(name);
const replacer = (k, v) => (typeof v === 'bigint' ? String(v) : v);

// 产物目录 → 上链文件（以 tpack-manifest.json 为准，不含 deploy.html 等工具文件）
const dirFiles = (dir) => outputsFromDir(dir);
const readReport = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'tpack-report.json'), 'utf8')); } catch { return null; } };

/** plan / diff / deploy-page 附带的服务费：需要源站点目录算节省额 */
async function feeFor(outDir, chainKey) {
  const src = arg('--src');
  if (!src) return { svc: null, json: { note: '加 --src <源站点目录> 可算出本次服务费；用 tapepack deploy 部署时自动报价并收取' } };
  const { chainContext, gasPriceOf } = await import('./onchain.mjs');
  const { quoteFee, feeJson } = await import('./deploy-run.mjs');
  const ctx = chainContext(chainKey);
  const svc = await quoteFee({ chainKey, gasPrice: await gasPriceOf(ctx), rawFiles: readSite(src), outputs: dirFiles(outDir), report: readReport(outDir), ctx });
  return { svc, json: feeJson(svc) };
}

function printQuote(q) {
  const lines = [
    `站点     ${q.site || q.container}（${q.chain}）`,
    `压缩     ${q.compression.inputBytes} → ${q.compression.outputBytes} 字节（省 ${q.compression.savedPct}%，${q.compression.incremental === 'delta' ? '增量更新' : '整体打包'}）`,
    `上传     ${q.upload.files.length} 个文件（${q.upload.bytes} 字节，${q.upload.txs} 笔写入），${q.upload.unchanged} 个未变`,
    `链上费用 ${q.chainCost.native} ${q.chainCost.currency}${q.chainCost.usd != null ? `（约 $${q.chainCost.usd}）` : ''}`,
  ];
  const f = q.serviceFee;
  if (f) {
    lines.push(f.free
      ? `服务费   免费${f.waived === 'no-live-price' ? '（取不到实时币价，本次不收）' : f.savedUsd != null ? `（本次节省 $${f.savedUsd}，不到 $0.1）` : ''}`
      : `服务费   ${f.native} ${q.chainCost.currency}（$${f.usd}，本次节省 $${f.savedUsd} × 20%${f.capped ? '，已封顶 $2' : ''}）→ ${f.to}`);
  }
  lines.push(`预估合计 ${q.total.native} ${q.total.currency}${q.total.usd != null ? `（约 $${q.total.usd}）` : ''}；充值多出的部分上传后退回`);
  if (f?.price) lines.push(`币价     ${q.chainCost.currency} $${f.price.usd}（${f.price.source}）`);
  if (q.upload.leftovers.length) lines.push(`链上多余 ${q.upload.leftovers.length} 个文件${flag('--remove-leftovers') ? '（将删除）' : '（保留；加 --remove-leftovers 删除）'}`);
  if (q.warning) lines.push('注意     ' + q.warning);
  console.error(lines.join('\n'));
}

/** 两种方案对比（链上已有档案时） */
function printChoices(ch, choiceJson) {
  const rows = Object.entries(ch.choices).map(([k, q], i) => {
    const c = choiceJson(q, { recommended: k === ch.recommended });
    const usd = (v) => (v == null ? '' : `（约 $${v < 0.01 ? Number(v.toPrecision(2)) : v.toFixed(2)}）`);
    const fee = !c.serviceFee ? '无' : c.serviceFee.free ? '免费' : `${c.serviceFee.native} ${c.chainCost.currency}${usd(c.serviceFee.usd)}`;
    return [`[${i + 1}] ${c.label}${c.recommended ? '（推荐）' : ''}：${c.what}`,
      `    上传 ${c.upload.files} 个文件、${c.upload.txs} 笔写入${c.upload.removes ? `、删除 ${c.upload.removes} 个旧文件` : ''}；链上费用 ${c.chainCost.native} ${c.chainCost.currency}${usd(c.chainCost.usd)}；服务费 ${fee}；合计 ${c.total.native} ${c.total.currency}${usd(c.total.usd)}`].join('\n');
  });
  const p = choiceJson(Object.values(ch.choices)[0]).price;
  console.error(['', '两种方案：', ...rows, `推荐：${ch.reason}`, ...(p ? [`币价：$${p.usd}（${p.source}）`] : []), ''].join('\n'));
}

async function confirm(question) {
  if (flag('--yes') || flag('-y')) return true;
  if (!process.stdin.isTTY) {
    console.error('非交互环境：确认无误后加 --yes 执行部署');
    return false;
  }
  const rl = (await import('node:readline/promises')).createInterface({ input: process.stdin, output: process.stderr });
  const ans = await rl.question(question);
  rl.close();
  return /^y(es)?$/i.test(ans.trim());
}

/** --key env:<变量名>：CI 用本地私钥；缺省浏览器授权（返回 null） */
const privateKeyArg = () => {
  const keyRef = arg('--key');
  if (!keyRef) return null;
  if (!keyRef.startsWith('env:')) throw new Error('私钥只从环境变量读：--key env:<变量名>，不要写在命令行里');
  const pk = process.env[keyRef.slice(4)];
  if (!pk) throw new Error(`没有找到私钥：请设置环境变量 ${keyRef.slice(4)}（容器持有人钱包的私钥）`);
  return pk;
};

function progress(e) {
  const w = (s) => console.error(s);
  if (e.t === 'operator:fund') w(`${e.topUp ? '补充' : '充值'}临时钱包 ${e.address}：${Number(e.amount) / 1e18}（等钱包确认）`);
  else if (e.t === 'operator:funded') w(`充值已到账 ${e.hash}`);
  else if (e.t === 'operator:authorise') w(`授权临时钱包写入 ${e.ttl / 3600} 小时（等钱包确认）`);
  else if (e.t === 'operator:authorised') w(`授权已生效 ${e.hash}，开始写入`);
  else if (e.t === 'file') w(`上传 ${e.done}/${e.total} ${e.path}`);
  else if (e.t === 'fee:paid') w(`服务费已支付：${e.hash}`);
  else if (e.t === 'fee:failed') w(`服务费转账失败（随余额退回，不收）：${e.error}`);
  else if (e.t === 'refund') w(`余额退回：${Number(e.amount) / 1e18}（${e.hash}）`);
  else if (e.t === 'refund:retry') w(`退款没成功（第 ${e.attempt} 次）：${e.error}，稍后重试`);
  else if (e.t === 'refund:failed') w(`退款重试后仍失败：${e.error}`);
  else if (e.t === 'cancelled') w('已停止：等在途交易落定后退款');
}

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
    single: flag('--single'),
    lossyImageAsWebp: flag('--lossy-webp'),
    minifyLoader: !flag('--dev-loader'),
    prune: flag('--no-prune') ? false : flag('--force-prune') ? 'force' : true,
    splitThreshold: arg('--split-threshold') ? Number(arg('--split-threshold')) : undefined,
    strategy: arg('--strategy') || 'auto',
    lazy: flag('--no-lazy') ? false : undefined,
    embedMax: flag('--no-embed') ? 0 : undefined,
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
} else if (cmd === 'deploy' && a) {
  const site = arg('--site');
  if (!site) throw new Error('--site <站点名> required（如 1.2.344；用容器地址时另加 --chain）');
  if (fs.existsSync(path.join(a, 'tpack-manifest.json'))) throw new Error('deploy 需要源站点目录（含 index.html），不是 TapePack 产物目录：会在部署时自动压缩');
  const { quoteDeploy, quoteChoices, choiceJson, quoteJson, runDeploy, deployViaBrowser, keyWallet } = await import('./deploy-run.mjs');
  const dryRun = flag('--dry-run'); // 只报价
  const privateKey = dryRun ? null : privateKeyArg();
  const chainKey = arg('--chain');
  const rpcUrls = arg('--rpc') ? [arg('--rpc')] : undefined;
  const from = privateKey ? keyWallet({ chainId: 0 }, privateKey).address : undefined;
  const params = {
    siteDir: a, site, outDir: arg('--out'), chainKey, rpcUrls, from,
    preset: arg('--preset') || 'balanced', strategy: arg('--strategy') || 'auto', removeLeftovers: flag('--remove-leftovers'),
    onProgress: (p) => p.phase === 'base' ? console.error('读取链上现有档案…')
      : p.phase === 'pack' ? console.error(p.mode === 'incremental' ? '压缩（增量方案）…' : p.mode === 'full' ? '压缩（整体方案）…' : '压缩…')
        : console.error('与链上比对…'),
  };
  if (flag('--full') && flag('--incremental')) throw new Error('--full 与 --incremental 只能选一个');
  let q;
  if (flag('--full') || flag('--incremental')) q = await quoteDeploy({ ...params, mode: flag('--full') ? 'full' : 'incremental' });
  else {
    // 没指定：链上已有档案时两种方案都报价，给用户选
    const ch = await quoteChoices(params);
    const keys = Object.keys(ch.choices);
    if (keys.length > 1) {
      printChoices(ch, choiceJson);
      let pick = ch.recommended;
      if (!dryRun && !flag('--yes') && process.stdin.isTTY) {
        const rl = (await import('node:readline/promises')).createInterface({ input: process.stdin, output: process.stderr });
        const ans = (await rl.question(`选择方案 [1] 增量上传 [2] 整体重传（回车 = 推荐的${ch.recommended === 'full' ? '整体重传' : '增量上传'}）：`)).trim();
        rl.close();
        if (ans === '1') pick = 'incremental'; else if (ans === '2') pick = 'full';
      } else if (!dryRun) console.error(`按推荐方案：${pick === 'full' ? '整体重传' : '增量上传'}（指定方案用 --incremental / --full）`);
      if (dryRun) {
        console.log(JSON.stringify({ site: quoteJson(ch.choices[pick]).site, recommended: ch.recommended, reason: ch.reason, choices: keys.map((k) => choiceJson(ch.choices[k], { recommended: k === ch.recommended })), deployed: false }, null, 2));
        process.exit(0);
      }
      q = ch.choices[pick];
      console.error('');
    } else {
      q = ch.choices[keys[0]];
      if (ch.unavailable?.incremental) console.error('增量上传不可用：' + ch.unavailable.incremental);
    }
  }
  const summary = quoteJson(q);
  printQuote(summary);
  if (!q.plan.calls.length) {
    console.log(JSON.stringify({ site: summary.site, chain: summary.chain, nothingToDo: true, message: '链上已是最新，无需上传' }, null, 2));
  } else if (dryRun) {
    console.log(JSON.stringify({ ...summary, deployed: false }, null, 2));
  } else if (!privateKey || await confirm(`用 ${from} 部署？(y/N) `)) {
    // 浏览器授权：钱包里的确认就是同意，终端不再多问
    const ac = new AbortController();
    process.once('SIGINT', () => { console.error('\n收到中断：当前这笔确认后停止并退款（再按一次强制退出，余额可用 tapepack refund 找回）'); ac.abort(); process.once('SIGINT', () => process.exit(130)); });
    const r = privateKey
      ? await runDeploy(q, { privateKey, onEvent: progress, signal: ac.signal })
      : await deployViaBrowser(q, {
        open: !flag('--no-open'), onEvent: progress, signal: ac.signal,
        onUrl: (url, operator) => console.error([
          `临时钱包 ${operator}：将被授权写入 ${summary.site || summary.container}（2 小时后自动失效，写完余额退回持有人）`,
          `请在浏览器里用持有人钱包${summary.holder ? ` ${summary.holder} ` : ''}确认充值与授权${flag('--no-open') ? '，打开' : '（已自动打开；没打开就手动访问）'}：`,
          `  ${url}`,
        ].join('\n')),
      });
    if (r.completed) {
      const usd = (v) => (v == null ? '' : `（$${v < 0.01 ? Number(v.toPrecision(2)) : v.toFixed(2)}）`);
      console.error(`\n已上链：${r.url}${r.gateway ? `  网关 ${r.gateway}` : ''}\n${r.uploaded.length} 个文件，${r.txs} 笔交易，实际花费 ${r.spent.native} ${r.spent.currency}${usd(r.spent.usd)}，`
        + `${r.serviceFee ? `其中服务费 ${r.serviceFee.native} ${r.spent.currency}${usd(r.serviceFee.usd)}` : '服务费免费'}；读链复核${r.verified ? '通过' : '有不一致'}`);
    }
    if (r.refundFailed) {
      console.error(`\n⚠ ${r.refundHint}`);
      process.exitCode = 1;
    }
    console.log(JSON.stringify(r, null, 2));
    if (!r.nothingToDo && (!r.completed || !r.verified)) process.exitCode = 1;
  } else {
    console.log(JSON.stringify({ ...summary, deployed: false }, replacer, 2));
    process.exitCode = 2;
  }
} else if (cmd === 'sites' && a) {
  // 钱包地址 → 在三条链上持有的站点（不记得站点名时查）
  const { listSites } = await import('./deploy-run.mjs');
  console.error('读取各链持有的站点（首次约 40 秒，之后有缓存）…');
  const r = await listSites(a, { chains: arg('--chain') ? arg('--chain').split(',') : undefined });
  for (const x of r.sites) console.error(`${x.deployable ? '✓' : '·'} ${x.site.padEnd(16)} ${x.chainName.padEnd(16)} ${x.status}`);
  for (const e of r.errors) console.error(`  ${e.chain} 读取失败：${e.error}`);
  console.log(JSON.stringify(r, null, 2));
} else if (cmd === 'refund') {
  const chainKey = arg('--chain') || a;
  if (!chainByKey(chainKey || '')) throw new Error('--chain bnb|xlayer|base required');
  const { refundLeftover } = await import('./deploy-run.mjs');
  console.log(JSON.stringify(await refundLeftover({ chainKey, to: arg('--to'), rpcUrls: arg('--rpc') ? [arg('--rpc')] : undefined }), null, 2));
} else if (cmd === 'plan' && a) {
  const container = arg('--container');
  if (!container) throw new Error('--container required');
  const chainKey = arg('--chain') || 'xlayer';
  const outputs = dirFiles(a);
  const plan = buildDeployPlan(outputs, container, { fallback: 'index.html', registry: chainByKey(chainKey).registry });
  const { svc, json } = await feeFor(a, chainKey);
  const { feeCall } = await import('./deploy-run.mjs');
  console.log(JSON.stringify({ ...planToJson(plan, { outDir: a, container }), serviceFee: json, serviceFeeCall: feeCall(svc) }));
} else if (cmd === 'inspect' && a) {
  console.log(JSON.stringify(await inspectSite(a, { fresh: flag('--fresh') }), null, 2));
} else if (cmd === 'diff' && a) {
  const site = arg('--site');
  if (!site) throw new Error('--site required');
  const outputs = dirFiles(a);
  const d = await diffSite(outputs, site, { fallback: '/index.html' });
  const { svc, json } = d.plan.calls.length ? await feeFor(a, chainById(d.site.chainId).key) : { svc: null, json: null };
  const { feeCall } = await import('./deploy-run.mjs');
  console.log(JSON.stringify({
    site: d.site,
    summary: {
      same: d.same.length, changed: d.changed.length, added: d.added.length, removed: d.removed.length,
      updateBytes: d.updateBytes, fullBytes: d.fullBytes,
      updateGas: d.planGas.gasTotal,
    },
    detail: { changed: d.changed, added: d.added, removed: d.removed, keptDot: d.keptDot }, // keptDot：链上点目录文件（.well-known/ 等），别的程序直接读，不删
    planCalls: d.plan.calls.map((c) => ({ op: c.op, path: c.path })),
    serviceFee: json, serviceFeeCall: feeCall(svc),
  }, null, 2));
} else if (cmd === 'deploy-page' && a) {
  const chainKey = arg('--chain') || 'xlayer';
  const { svc } = await feeFor(a, chainKey);
  const r = generateDeployPage(a, {
    container: arg('--container') || '',
    chainKey,
    siteName: arg('--site') || '',
    fee: svc && svc.feeWei > 0n ? { chainKey, to: svc.to, wei: svc.feeWei, usd: svc.feeUsd } : null,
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
} else {
  console.log('usage: tapepack pack|estimate|deploy|sites|refund|plan|inspect|diff|deploy-page|serve-deploy ...（详见 README）');
  if (cmd) process.exitCode = 1;
}
