// 操作员模式上传的分叉链端到端测试（不发真实交易）。
// 先起一个分叉 X Layer 的本地节点（chainId 196，支持 impersonate），例如 Hardhat：
//   hardhat.config: networks.hardhat = { chainId: 196, forking: { url: 'https://rpc.xlayer.tech' },
//                                       chains: { 196: { hardforkHistory: { cancun: 0 } } } }
//   npx hardhat node --port 8547
// 再运行：node scripts/fork-upload-test.mjs [http://127.0.0.1:8547] [持有人地址] [站点名]
// 用真实持有人身份（impersonate）把改过的示例站点传到其容器，验证：充值 → 授权 → 写入 → 退款 → 复核、
// 二次上传零调用、中途取消照常退款、残留余额找回。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { pack } from '../packages/core/src/pack.mjs';
import {
  chainContext, resolveContainer, planUpload, uploadWithOperator, refundOperator, operatorStatus, memoryKeyStore, fetchBase,
} from '../packages/core/src/onchain.mjs';
import { baseFromDir, outputsFromDir } from '../packages/core/src/pack.mjs';
import { archiveState } from '../packages/core/src/incremental.mjs';
import { gunzipSync } from 'node:zlib';

const RPC = process.argv[2] || 'http://127.0.0.1:8547';
const HOLDER = process.argv[3] || '0xf64be6a1975af587c8883271ec46f72960cee7f3';
const SITE = process.argv[4] || '1.2.344';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

const raw = async (method, params = []) => {
  const j = await (await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json();
  if (j.error) { const e = new Error(j.error.message); e.code = j.error.code; throw e; }
  return j.result;
};
// 主钱包桩：分叉节点上 impersonate 持有人，eth_sendTransaction 由节点代签
const wallet = { request: ({ method, params }) => raw(method, params) };
await raw('hardhat_impersonateAccount', [HOLDER]);
await raw('hardhat_setBalance', [HOLDER, '0x' + (10n ** 19n).toString(16)]); // 仅分叉链：本地节点 gas 价远高于主网，补足测试余额
await raw('evm_mine', []); // 让 latest 落在本地块上（分叉块本身对 chainId 196 没有硬分叉表）

const ctx = chainContext('xlayer', { rpcUrls: [RPC] });
const balance = async (a) => BigInt(await raw('eth_getBalance', [a, 'latest']));
const fmt = (w) => (Number(w) / 1e18).toFixed(9) + ' OKB';

// 改过的示例站点：page2 改文案 + 60KB 随机资产（存储组 > 24KB → putFile + 2 次 appendChunk）
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tpk-fork-'));
fs.cpSync(path.join(ROOT, 'test/fixture-site'), path.join(tmp, 'site'), { recursive: true });
fs.appendFileSync(path.join(tmp, 'site/page2.html'), '\n<p>fork upload test ' + Date.now() + '</p>\n');
const big = new Uint8Array(60_000).map(() => (Math.random() * 256) | 0);
fs.writeFileSync(path.join(tmp, 'site/img/blob.bin'), big); // fixture 已引用 img/blob.bin（fetch），替换为大文件
await pack(path.join(tmp, 'site'), path.join(tmp, 'out'), {});
const outputs = fs.readdirSync(path.join(tmp, 'out')).filter((n) => !n.startsWith('tpack-'))
  .map((n) => ({ path: n, bytes: new Uint8Array(fs.readFileSync(path.join(tmp, 'out', n))) }));

const site = await resolveContainer(ctx, SITE);
assert.equal(site.holder.toLowerCase(), HOLDER.toLowerCase(), '持有人不符');
console.log('容器', site.name, site.container);

// —— 1) 正常上传 ——
let plan = await planUpload(ctx, site.container, outputs);
console.log('计划：待传', plan.todo, '跳过', plan.skipped, '调用', plan.calls.length, '预估', fmt(plan.costWei));
assert.ok(plan.calls.some((c) => c.op === 'appendChunk'), '应包含多块文件');
const keys = memoryKeyStore();
const holderBefore = await balance(HOLDER);
const events = [];
const res = await uploadWithOperator({ ctx, wallet, holder: HOLDER, plan, keys, onEvent: (e) => { events.push(e.t); if (e.t === 'file') console.log(`  上传中 ${e.done}/${e.total} ${e.path}`); } });
const holderAfter = await balance(HOLDER);
console.log('事件', [...new Set(events)].join(' → '));
console.log('充值', fmt(res.funded), '退回', fmt(res.refunded), '操作员实耗', fmt(res.spent), '主钱包总支出', fmt(holderBefore - holderAfter));
assert.ok(res.verified.length === plan.todo.length && res.verified.every((v) => v.ok), '复核失败：' + JSON.stringify(res.verified));
assert.equal(await balance(res.operator), 0n, '操作员应清零');
assert.equal(keys.load(ctx.chainId), null, '钥匙应已删除');
assert.ok(events.indexOf('operator:fund') < events.indexOf('operator:authorise') && events.indexOf('operator:authorise') < events.indexOf('tx'), '顺序应为 充值→授权→写入');

// —— 2) 再传一次：全部跳过 ——
plan = await planUpload(ctx, site.container, outputs);
assert.equal(plan.calls.length, 0, '二次上传应无调用');
console.log('二次上传：跳过', plan.skipped.length, '个文件，0 笔调用 ✓');

// —— 3) 中途取消：第一笔确认后停止，照常退款 ——
const changed = outputs.map((o) => (o.path === 'g0.tpk' || o.path === 'g1.tpk') ? { ...o, bytes: o.bytes.slice(0, o.bytes.length - 1) } : o);
plan = await planUpload(ctx, site.container, changed);
const ac = new AbortController();
const r3 = await uploadWithOperator({ ctx, wallet, holder: HOLDER, plan, keys, signal: ac.signal, onEvent: (e) => { if (e.t === 'tx' && e.i === 1) ac.abort(); } });
assert.equal(r3.txs.filter(Boolean).length >= 1, true);
assert.equal(await balance(r3.operator), 0n, '取消后操作员应清零');
console.log('取消：写入', r3.uploaded.length, '个文件后停止，退回', fmt(r3.refunded), '✓');

// —— 3b) 在多块文件中途取消：链上留下半个文件，下次计划必须重传它（不能因声明的 SHA 相同而跳过）——
// 以第 3 步后的链上状态为基准（g0 已是 changed 版），只让 g1 不同
const changed2 = changed.map((o) => o.path === 'g1.tpk' ? { ...o, bytes: o.bytes.slice(0, o.bytes.length - 1) } : o);
plan = await planUpload(ctx, site.container, changed2);
assert.deepEqual(plan.todo, ['g1.tpk']);
assert.ok(plan.calls[0].op === 'putFile' && plan.calls[1].op === 'appendChunk');
const ac2 = new AbortController();
await uploadWithOperator({ ctx, wallet, holder: HOLDER, plan, keys, signal: ac2.signal, onEvent: (e) => { if (e.t === 'tx' && e.i === 1) ac2.abort(); } });
const again = await planUpload(ctx, site.container, changed2);
assert.ok(again.todo.includes('g1.tpk'), '半个文件应被识别为未完成：' + JSON.stringify(again.todo));
console.log('多块中途取消：g1.tpk 只写了首块，下次计划仍会重传 ✓');

// —— 4) 残留余额找回（模拟上次关页面：钥匙在、钱在临时钱包里）——
const { Wallet } = await import('ethers');
const lost = Wallet.createRandom();
keys.save(ctx.chainId, lost.privateKey);
await wallet.request({ method: 'eth_sendTransaction', params: [{ from: HOLDER, to: lost.address, value: '0x' + (10n ** 15n).toString(16) }] });
const st = await operatorStatus(ctx, keys);
const rec = await refundOperator({ ctx, keys, to: HOLDER });
assert.ok(rec.refunded > 0n && (await balance(lost.address)) === 0n);
console.log('找回：临时钱包', fmt(st.balance), '→ 退回', fmt(rec.refunded), '✓');

// —— 5) 增量更新：v1 全量上链 → 改一页 → 以链上现有档案为基准，只传增量卷 + 入口 → 读回核对 ——
plan = await planUpload(ctx, site.container, outputs);
if (plan.calls.length) await uploadWithOperator({ ctx, wallet, holder: HOLDER, plan, keys });
fs.appendFileSync(path.join(tmp, 'site/page2.html'), '\n<p>incremental v2</p>\n');
const base = await fetchBase(ctx, site.container);
assert.ok(base && base.groups.length >= 2, '应能从链上读出卷表与各卷');
// 新格式档案：存储卷在文本层索引里有记录 → 不下载（本例 g1 含 60KB 资产）
assert.ok(base.skipped > 50_000 && base.volumes.some((v) => !v.gz && !v.bytes), `存储卷应免下载：downloaded ${base.downloaded} skipped ${base.skipped}`);
console.log('增量基准：下载', base.downloaded, 'B，免下载（按索引）', base.skipped, 'B');
const { report: rep2 } = await pack(path.join(tmp, 'site'), path.join(tmp, 'out2'), { base });
assert.equal(rep2.incremental.mode, 'delta', JSON.stringify(rep2.incremental));
const outputs2 = outputsFromDir(path.join(tmp, 'out2')); // 含增量保留卷（keep，未下载的存储卷无字节）
assert.ok(outputs2.some((o) => o.keep && !o.bytes), '应有未下载的保留卷');
const plan2 = await planUpload(ctx, site.container, outputs2);
assert.ok(!plan2.todo.some((p) => /^g\d/.test(p)), '旧卷不应重传：' + plan2.todo);
assert.ok(plan2.todo.some((p) => /^d\d/.test(p)), '应上传增量卷');
const fullBytes = outputs.reduce((s, o) => s + o.bytes.length, 0);
console.log('增量：只传', plan2.todo, plan2.bytes, 'B（整站', fullBytes, 'B）；变化', rep2.incremental.changed);
await uploadWithOperator({ ctx, wallet, holder: HOLDER, plan: plan2, keys });
const gunzip = async (u8) => new Uint8Array(gunzipSync(u8));
const onChain = await archiveState((await fetchBase(ctx, site.container)).volumes, { gunzip });
const local = await archiveState(baseFromDir(path.join(tmp, 'out2')).volumes, { gunzip });
assert.deepEqual([...onChain.files.entries()].map(([p, x]) => p + x.sha).sort(), [...local.files.entries()].map(([p, x]) => p + x.sha).sort());
console.log('增量上链后读回：站点', onChain.files.size, '个文件与本地 v2 逐一一致 ✓');

fs.rmSync(tmp, { recursive: true, force: true });
console.log('分叉链端到端：全部通过');
