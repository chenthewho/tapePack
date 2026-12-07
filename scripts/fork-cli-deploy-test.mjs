// 命令行 / MCP 部署（含服务费）的分叉链端到端测试（不发真实交易）。
// 先起分叉 X Layer 的本地节点（做法见 fork-upload-test.mjs 开头），再运行：
//   node scripts/fork-cli-deploy-test.mjs [http://127.0.0.1:8547] [持有人地址] [站点名]
// 分叉链上把站点容器 NFT 转给新生成的测试钱包，用它的私钥走：
//   ① deploy-run 直接调用（固定币价）：服务费恰好到账、余额退回、读链复核、钥匙删除；再部署零调用
//   ② 中途停止：不收服务费、余额退回；接着续传完成并收费
//   ③ CLI 子进程 tapepack deploy（浏览器授权，不给私钥；模拟授权页代持有人确认；实时币价）
//   ⑤ 钱包拒签：命令行中止，持有人与收款地址余额都不动
//   ④ MCP tapepack_deploy：先报价（不花钱），confirm=true 给出授权页 → 后台上传 → tapepack_deploy_status 查到完成
// 实时币价在需要代理的环境里要 NODE_USE_ENV_PROXY=1（Node ≥ 22.21）。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { Wallet, Interface, getAddress } from 'ethers';
import { chainContext, resolveContainer, INTERFACES } from '../packages/core/src/onchain.mjs';
import { quoteDeploy, runDeploy, fileKeyStore, quoteJson } from '../packages/core/src/deploy-run.mjs';
import { FEE_TO, FEE_CAP_USD } from '../packages/core/src/fee.mjs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const RPC = process.argv[2] || 'http://127.0.0.1:8547';
const HOLDER = getAddress(process.argv[3] || '0xf64be6a1975af587c8883271ec46f72960cee7f3');
const SITE = process.argv[4] || '1.2.344';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PRICE = 112; // ① ② 用固定币价，金额可精确核对

const raw = async (method, params = []) => {
  const j = await (await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json();
  if (j.error) throw new Error(j.error.message);
  return j.result;
};
const balance = async (a) => BigInt(await raw('eth_getBalance', [a, 'latest']));
const fmt = (w) => (Number(w) / 1e18).toFixed(9) + ' OKB';
const ctx = chainContext('xlayer', { rpcUrls: [RPC] });
const feeTo = getAddress(FEE_TO.xlayer);

// —— 准备：容器 NFT 转给测试钱包 ——
await raw('evm_mine', []);
const target = await resolveContainer(ctx, SITE);
assert.equal(getAddress(target.holder), HOLDER, '持有人与参数不符');
const test = Wallet.createRandom();
await raw('hardhat_setBalance', [test.address, '0x' + (10n ** 19n).toString(16)]);
await raw('hardhat_impersonateAccount', [HOLDER]);
await raw('hardhat_setBalance', [HOLDER, '0x' + (10n ** 19n).toString(16)]);
const erc721 = new Interface(['function transferFrom(address from, address to, uint256 tokenId)']);
await raw('eth_sendTransaction', [{ from: HOLDER, to: target.cpu, data: erc721.encodeFunctionData('transferFrom', [HOLDER, test.address, target.tokenId]) }]);
const canEdit = INTERFACES.registry.decodeFunctionResult('canEdit', await raw('eth_call', [{ to: ctx.registry, data: INTERFACES.registry.encodeFunctionData('canEdit', [target.container, test.address]) }, 'latest']))[0];
assert.ok(canEdit, '转让后测试钱包应可编辑容器');
console.log(`测试钱包 ${test.address} 已持有 ${target.name}（容器 ${target.container}）`);

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tapepack-home-'));
const keys = () => fileKeyStore({ dir: home, holder: test.address });
const keyFile = path.join(home, `operator-${ctx.chainId}.json`);
// 每轮改一下站点内容，确保有东西要传
const site = fs.mkdtempSync(path.join(os.tmpdir(), 'tapepack-site-'));
fs.cpSync(path.join(ROOT, 'test/fixture-site'), site, { recursive: true });
// 改可见文本（注释会被压缩掉、没被引用的文件会被剪枝，都不算改动）
const touch = (tag) => {
  const p = path.join(site, 'index.html');
  fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('</body>', `<p>${tag} ${Date.now()}</p></body>`));
};

// —— ① 直接调用：完整部署 + 服务费 ——
touch('run1');
let q = await quoteDeploy({ siteDir: site, site: SITE, rpcUrls: [RPC], from: test.address, prices: { xlayer: PRICE } });
console.log('① 报价', JSON.stringify(quoteJson(q).serviceFee));
assert.ok(q.plan.calls.length > 0);
assert.ok(q.svc.feeWei > 0n, '分叉链 gas 价下应有服务费');
assert.ok(q.svc.feeUsd <= FEE_CAP_USD + 1e-9);
let [toBefore, meBefore] = await Promise.all([balance(feeTo), balance(test.address)]);
let r = await runDeploy(q, { privateKey: test.privateKey, keys: keys() });
let [toAfter, meAfter] = await Promise.all([balance(feeTo), balance(test.address)]);
assert.ok(r.completed && r.verified, '应完成且读链复核通过');
assert.equal(toAfter - toBefore, q.svc.feeWei, '收款地址应恰好收到服务费');
assert.equal(BigInt(r.serviceFee.wei), q.svc.feeWei);
assert.ok(meBefore - meAfter >= q.svc.feeWei, '持有人支出应包含服务费');
assert.ok(!fs.existsSync(keyFile), '退款后应删除临时钥匙');
assert.ok((await balance(r.operator)) === 0n || (await balance(r.operator)) < 10n ** 12n, '临时钱包余额应已退回');
console.log(`① 完成：${r.uploaded.length} 个文件、${r.txs} 笔交易，服务费 ${fmt(q.svc.feeWei)} 已到账，持有人共支出 ${fmt(meBefore - meAfter)}`);

q = await quoteDeploy({ siteDir: site, site: SITE, rpcUrls: [RPC], from: test.address, prices: { xlayer: PRICE } });
assert.equal(q.plan.calls.length, 0, '内容没变，再部署应零调用');
assert.equal(q.svc, null);
console.log('① 再部署：链上已是最新，零调用、不收费');

// —— ② 中途停止：不收费、退款；续传完成后收费 ——
touch('run2');
// 不可压缩的内容进已引用的脚本：多写几块，停得下来
fs.appendFileSync(path.join(site, 'js/app.js'), `\nwindow.__pad=${JSON.stringify(Buffer.from(Array.from({ length: 60_000 }, () => Math.random() * 256 | 0)).toString('base64'))};\n`);
q = await quoteDeploy({ siteDir: site, site: SITE, rpcUrls: [RPC], from: test.address, prices: { xlayer: PRICE } });
const ac = new AbortController();
toBefore = await balance(feeTo);
r = await runDeploy(q, { privateKey: test.privateKey, keys: keys(), signal: ac.signal, window: 1, onEvent: (e) => { if (e.t === 'tx' && e.i === 1) ac.abort(); } });
assert.equal(r.completed, false, '停止后不应完成');
assert.equal(r.serviceFee, null, '停止不收服务费');
assert.equal(await balance(feeTo), toBefore);
assert.ok(!fs.existsSync(keyFile), '停止后照常退款并删钥匙');
console.log(`② 停止：写了 ${r.uploaded.length} 个文件，未收服务费，余额已退回`);
q = await quoteDeploy({ siteDir: site, site: SITE, rpcUrls: [RPC], from: test.address, prices: { xlayer: PRICE } });
r = await runDeploy(q, { privateKey: test.privateKey, keys: keys() });
assert.ok(r.completed && r.verified);
assert.equal((await balance(feeTo)) - toBefore, q.svc?.feeWei ?? 0n, '续传完成后按续传那次的报价收费');
console.log(`② 续传完成：服务费 ${fmt(q.svc?.feeWei ?? 0n)}（${q.svc?.mode}）`);

// ③ ④ 改动要大且可压缩（省得多），节省额才过免费门槛，实际收到服务费
const bulk = (tag) => fs.writeFileSync(path.join(site, 'js/app.js'), fs.readFileSync(path.join(ROOT, 'test/fixture-site/js/app.js'), 'utf8')
  + Array.from({ length: 4000 }, (_, i) => `\nwindow.__${tag}_${i} = { id: ${i}, label: "item ${tag} ${i}", tags: ["alpha", "beta", "gamma"] };`).join(''));

// 模拟授权页：走与真实页面相同的接口（/api/connect、/api/state、/api/result），把钱包请求交给分叉节点代持有人签名
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function fakePage(url, account, { reject = false, sid = 'tab-' + Math.random().toString(36).slice(2), expectOtherTab = false } = {}) {
  const u = new URL(url), t = u.searchParams.get('t');
  const api = (p, body) => fetch(`${u.origin}${p}?t=${t}&sid=${sid}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, sid }) } : {}).then((r) => r.json());
  if (expectOtherTab) {
    // 同一授权页的第二个标签页：连不上、拿不到待签请求
    await raw('hardhat_impersonateAccount', [account]);
    const c2 = await api('/api/connect', { account, chainId: '0xc4' });
    assert.equal(c2.ok, false, '第二个标签页不应放行');
    assert.equal(c2.tab, 'other');
    for (let i = 0; i < 20; i++) {
      const st = await api('/api/state').catch(() => null);
      if (!st) break; // 主标签页那边已部署完、授权页服务已关
      assert.equal(st.pending, null, '第二个标签页拿不到待签请求');
      await sleep(250);
    }
    return { rejected: true };
  }
  const wrong = await api('/api/connect', { account: HOLDER, chainId: '0xc4' }); // 原持有人已把 NFT 转出：应被拒
  assert.equal(wrong.ok, false, '非持有人钱包不应放行');
  await raw('hardhat_impersonateAccount', [account]);
  const c = await api('/api/connect', { account, chainId: '0xc4' });
  assert.ok(c.ok, c.reason);
  const signed = [];
  for (;;) {
    let s;
    try { s = await api('/api/state'); } catch { return { signed }; } // 授权页服务已关
    if (s.pending) {
      const p = s.pending;
      if (reject && p.method === 'eth_sendTransaction') await api('/api/result', { id: p.id, error: { code: 4001, message: 'User rejected the request.' } });
      else {
        try { const result = await raw(p.method, p.params); if (p.method === 'eth_sendTransaction') signed.push(p.params[0].value && BigInt(p.params[0].value) > 0n ? '充值' : '授权'); await api('/api/result', { id: p.id, result }); }
        catch (e) { await api('/api/result', { id: p.id, error: { message: e.message } }); }
      }
    }
    if (s.done || s.error) return { ...s, signed };
    await sleep(300);
  }
}
/** 起命令行子进程：url 为它给出的授权页地址，done 为退出结果 */
function cliRun(args, env) {
  const ch = spawn(process.execPath, [path.join(ROOT, 'packages/core/src/cli.mjs'), ...args], { env });
  let out = '', err = '', urlSeen;
  const url = new Promise((r) => { urlSeen = r; });
  ch.stdout.on('data', (d) => { out += d; });
  ch.stderr.on('data', (d) => { err += d; const m = err.match(/http:\/\/127\.0\.0\.1:\d+\/\?t=[0-9a-f]+/); if (m) urlSeen(m[0]); });
  const done = new Promise((resolve) => ch.on('exit', (code) => { urlSeen(null); resolve({ code, out, err }); }));
  return { url, done };
}
const env = { ...process.env, TAPEPACK_HOME: home };
delete env.TAPEPACK_PRIVATE_KEY;

// —— ③ CLI 子进程：浏览器授权（不给私钥）——
touch('run3'); bulk('run3');
toBefore = await balance(feeTo);
const run3 = cliRun(['deploy', site, '--site', SITE, '--rpc', RPC, '--no-open'], env);
const url3 = await run3.url;
assert.ok(url3, '命令行应给出授权页地址');
const page3 = await fakePage(url3, test.address);
const cli = await run3.done;
if (cli.code !== 0) { console.error(cli.err); throw new Error('CLI 部署失败：exit ' + cli.code); }
const out = JSON.parse(cli.out);
assert.ok(out.completed && out.verified, 'CLI 部署应完成且复核通过');
assert.equal(out.holder, test.address);
assert.match(cli.err, /临时钱包 0x[0-9a-fA-F]{40}：将被授权写入/, '命令行应给出临时钱包地址');
assert.deepEqual(page3.signed, ['充值', '授权'], '授权页应依次确认充值与授权：' + page3.signed);
assert.ok(page3.done?.completed && page3.done?.verified, '授权页应拿到完成结果');
assert.match(cli.err, /已上链：tape:\/\//, '命令行应打印结果摘要');
const cliFee = out.serviceFee ? BigInt(out.serviceFee.wei) : 0n;
assert.equal((await balance(feeTo)) - toBefore, cliFee);
console.log(`③ CLI（浏览器授权）：页面确认 ${page3.signed.length} 笔（${page3.signed.join('、')}），完成，服务费 ${out.serviceFee ? fmt(cliFee) + ` ($${out.serviceFee.usd})` : '免费（取不到实时币价或节省不足）'}`);
if (process.env.EXPECT_FEE) assert.ok(cliFee > 0n, 'CLI 应实际收到服务费（EXPECT_FEE：确认能取到实时币价时设）');

// —— ⑤ 钱包拒签：什么都不动 ——
touch('run5');
const [feeBefore5, meBefore5] = await Promise.all([balance(feeTo), balance(test.address)]);
const run5 = cliRun(['deploy', site, '--site', SITE, '--rpc', RPC, '--no-open'], env);
const page5 = await fakePage(await run5.url, test.address, { reject: true });
const cli5 = await run5.done;
assert.notEqual(cli5.code, 0, '拒签后命令行应以失败退出');
assert.equal(await balance(feeTo), feeBefore5, '拒签不收服务费');
assert.equal(await balance(test.address), meBefore5, '拒签持有人余额不变');
assert.equal(page5.error?.rejected, true, '授权页应显示钱包拒签');
console.log('⑤ 钱包拒签：命令行中止，持有人余额与收款地址都没动');

// 持有人在某段时间内发出的交易数（分叉节点上逐块数）
async function holderTxsSince(fromBlock) {
  const latest = Number(BigInt(await raw('eth_blockNumber')));
  let n = 0;
  for (let b = fromBlock; b <= latest; b++) {
    const blk = await raw('eth_getBlockByNumber', ['0x' + b.toString(16), true]);
    n += blk.transactions.filter((x) => x.from.toLowerCase() === test.address.toLowerCase()).length;
  }
  return n;
}

// —— ⑥ 同一授权页开了两个标签页：第二个连不上、拿不到请求，只充值一次 ——
touch('run6'); bulk('run6');
let fromBlock = Number(BigInt(await raw('eth_blockNumber'))) + 1;
const run6 = cliRun(['deploy', site, '--site', SITE, '--rpc', RPC, '--no-open', '--incremental'], env);
const url6 = await run6.url;
const pageA = fakePage(url6, test.address, { sid: 'tab-A' });
await sleep(400); // A 先连上
const pageB = await fakePage(url6, test.address, { sid: 'tab-B', expectOtherTab: true });
const page6 = await pageA;
const cli6 = await run6.done;
assert.equal(cli6.code, 0, cli6.err);
assert.ok(pageB.rejected);
const holderTx6 = await holderTxsSince(fromBlock);
assert.ok(holderTx6 <= 2, `持有人只应签充值 + 授权（按需）至多 2 笔，实际 ${holderTx6}`);
console.log(`⑥ 两个标签页：第二个被拒、拿不到请求；持有人共签 ${holderTx6} 笔（${page6.signed.join('、') || '无需签名'}）`);

// —— ⑦ 同时启动两次部署：第二个因本机锁直接报错，不开授权页、不要求充值 ——
touch('run7'); bulk('run7');
fromBlock = Number(BigInt(await raw('eth_blockNumber'))) + 1;
const run7a = cliRun(['deploy', site, '--site', SITE, '--rpc', RPC, '--no-open', '--incremental'], env);
const url7 = await run7a.url;
const run7b = cliRun(['deploy', site, '--site', SITE, '--rpc', RPC, '--no-open', '--incremental'], env);
const url7b = await run7b.url;
const cli7b = await run7b.done;
assert.equal(url7b, null, '第二个部署不应给出授权页');
assert.notEqual(cli7b.code, 0);
assert.match(cli7b.err, /本机已有一个部署正在使用这条链的临时钱包/);
const page7 = await fakePage(url7, test.address);
const cli7a = await run7a.done;
assert.equal(cli7a.code, 0, cli7a.err);
const holderTx7 = await holderTxsSince(fromBlock);
assert.ok(holderTx7 <= 2, `只应有一个部署要求签名，实际持有人签了 ${holderTx7} 笔`);
console.log(`⑦ 同时两次部署：第二个被本机锁拦下（${cli7b.err.match(/本机已有[^：]*/)[0]}）；第一个完成，持有人共签 ${holderTx7} 笔`);

// —— ④ MCP：报价 → confirm 打开授权页 → 后台上传 → 查进度 ——
touch('run4'); bulk('run4');
const transport = new StdioClientTransport({ command: process.execPath, args: [path.join(ROOT, 'packages/mcp/src/server.mjs')], env: { ...env, TAPEPACK_RPC: RPC }, stderr: 'ignore' });
const client = new Client({ name: 'fork-test', version: '0.0.0' });
await client.connect(transport);
try {
  const call = async (name, args) => {
    const res = await client.callTool({ name, arguments: args }, undefined, { timeout: 600_000 });
    if (res.isError) throw new Error(res.content[0].text);
    return JSON.parse(res.content[0].text);
  };
  toBefore = await balance(feeTo);
  const quote = await call('tapepack_deploy', { siteDir: site, site: SITE });
  assert.equal(quote.deployed, false, '不带 confirm 只报价');
  assert.equal(await balance(feeTo), toBefore, '报价不花钱');
  // 链上已有档案：给出增量 / 整体两种方案，各自有费用
  assert.deepEqual(quote.choices.map((c) => c.mode).sort(), ['full', 'incremental'], '应给出两种方案');
  assert.ok(quote.choices.every((c) => c.chainCost.native > 0 && c.upload.txs > 0));
  assert.ok(quote.recommended && quote.reason);
  const inc = quote.choices.find((c) => c.mode === 'incremental'), fullC = quote.choices.find((c) => c.mode === 'full');
  console.log(`④ MCP 报价两种方案：增量 ${inc.upload.txs} 笔 ${inc.total.native} OKB；整体 ${fullC.upload.txs} 笔 ${fullC.total.native} OKB（删除 ${fullC.upload.removes} 个旧文件）；推荐 ${quote.recommended}：${quote.reason}`);
  // 用户选了增量
  const started = await call('tapepack_deploy', { siteDir: site, site: SITE, confirm: true, mode: 'incremental', openBrowser: false });
  assert.equal(started.status, 'waiting-wallet');
  assert.match(started.message, /等待在浏览器授权页/);
  assert.match(started.operator, /^0x[0-9a-fA-F]{40}$/);
  const page4 = await fakePage(started.authUrl, test.address);
  let st;
  for (;;) { st = await call('tapepack_deploy_status', { jobId: started.jobId }); if (st.status === 'done' || st.status === 'failed') break; await sleep(500); }
  assert.equal(st.status, 'done', st.error);
  assert.match(st.message, /^已上链：tape:\/\//, 'status.message 是给对话的一句话');
  assert.ok(st.result.completed && st.result.verified, 'MCP 部署应完成且复核通过');
  const after = await call('tapepack_deploy', { siteDir: site, site: SITE });
  assert.equal(after.nothingToDo, true, '按增量部署完，再报价应无需上传');
  const mcpFee = st.result.serviceFee ? BigInt(st.result.serviceFee.wei) : 0n;
  assert.equal((await balance(feeTo)) - toBefore, mcpFee);
  if (process.env.EXPECT_FEE) assert.ok(mcpFee > 0n, 'MCP 应实际收到服务费');
  console.log(`④ MCP（浏览器授权）：报价 → confirm 给出授权页与临时钱包 → 页面确认 ${page4.signed.length} 笔 → 后台完成，服务费 ${st.result.serviceFee ? fmt(mcpFee) + ` ($${st.result.serviceFee.usd})` : '免费'}`);
} finally { await client.close(); }

fs.rmSync(home, { recursive: true, force: true });
fs.rmSync(site, { recursive: true, force: true });
console.log('全部通过');
