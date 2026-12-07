// 命令行 / MCP 部署：币价后备、服务费报价、本地钱包签名、钥匙存取、整体重打不带基准遗留的延后支持
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Wallet, Transaction } from 'ethers';
import { fetchLivePrices, fetchPriceQuotes, oraclePrice, ORACLES } from '../packages/core/src/prices.mjs';
import { quoteFee, feeCall, feeJson, keyWallet, fileKeyStore } from '../packages/core/src/deploy-run.mjs';
import { FEE_TO } from '../packages/core/src/fee.mjs';
import { pack, baseFromDir } from '../packages/core/src/pack.mjs';
import { G_LAZY, LAZY_RUNTIME_MARK } from '../packages/core/src/assemble.mjs';
import { extractAll } from '../packages/core/src/tpk.mjs';
import { gunzipSync } from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const json = (body, ok = true) => Promise.resolve({ ok, status: ok ? 200 : 429, json: () => Promise.resolve(body) });
const f = (p, n) => ({ path: p, bytes: new Uint8Array(n) });
const raw = Array.from({ length: 20 }, (_, i) => f(`a${i}.js`, 30_000));
const out = [f('index.html', 3_000), f('g0.tpk', 120_000)];

test('币价：CoinGecko 限流时由 OKX / Binance 补齐', async () => {
  const seen = [];
  const fetchImpl = (url) => {
    seen.push(new URL(url).host);
    if (url.includes('coingecko')) return json({}, false);
    if (url.includes('okx')) return url.includes('OKB') ? json({ data: [{ last: '112.5' }] }) : json({ data: [] });
    if (url.includes('binance')) return json([{ symbol: 'BNBUSDT', price: '734' }, { symbol: 'ETHUSDT', price: '2415' }]);
    throw new Error('unexpected ' + url);
  };
  assert.deepEqual(await fetchLivePrices({ fetchImpl, oracle: false }), { xlayer: 112.5, bnb: 734, base: 2415 });
  assert.ok(seen.includes('api.binance.com'));
});

test('币价：各来源并行请求，按优先级合并（CoinGecko 优先）；全部失败返回 null', async () => {
  const fetchImpl = (url) => {
    if (url.includes('coingecko')) return json({ binancecoin: { usd: 700 }, okb: { usd: 110 }, ethereum: { usd: 2400 } });
    if (url.includes('okx')) return json({ data: [{ last: '999' }] });
    return json([{ symbol: 'BNBUSDT', price: '999' }, { symbol: 'ETHUSDT', price: '999' }]);
  };
  assert.deepEqual(await fetchLivePrices({ fetchImpl, oracle: false }), { bnb: 700, xlayer: 110, base: 2400 });
  // 慢来源不拖住快来源：CoinGecko 超时，OKX / Binance 照样补齐
  const slowCg = (url, { signal }) => url.includes('coingecko')
    ? new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('timeout'))))
    : fetchImpl(url);
  const t0 = Date.now();
  const alive = setTimeout(() => {}, 5000); // AbortSignal.timeout 的定时器不撑住事件循环（真实请求有连接撑着）
  assert.deepEqual(await fetchLivePrices({ fetchImpl: slowCg, timeoutMs: 200, oracle: false }), { xlayer: 999, bnb: 999, base: 999 });
  clearTimeout(alive);
  assert.ok(Date.now() - t0 < 1000, '并行：总耗时约等于一次超时');
  assert.equal(await fetchLivePrices({ fetchImpl: () => Promise.reject(new Error('offline')), oracle: false }), null);
});

test('服务费报价：有实时价按网页版标准收；取不到实时价不收', async () => {
  const gasPrice = 10n ** 9n / 20n;
  const live = await quoteFee({ chainKey: 'bnb', gasPrice, rawFiles: raw, outputs: out, report: null, prices: { bnb: 600 } });
  assert.equal(live.live, true);
  assert.equal(live.feeWei, live.savedWei / 5n);
  assert.equal(live.to, FEE_TO.bnb);
  const call = feeCall(live);
  assert.equal(call.to.toLowerCase(), FEE_TO.bnb);
  assert.equal(BigInt(call.value), live.feeWei);
  assert.equal(call.data, '0x');
  const none = await quoteFee({ chainKey: 'bnb', gasPrice, rawFiles: raw, outputs: out, report: null, prices: null });
  assert.equal(none.free, true);
  assert.equal(none.feeWei, 0n);
  assert.equal(feeJson(none).waived, 'no-live-price');
  assert.equal(feeCall(none), null);
});

test('服务费报价：增量按 pack 报告里的变化文件计', async () => {
  const report = { incremental: { mode: 'delta', changed: ['a0.js'] } };
  const r = await quoteFee({ chainKey: 'bnb', gasPrice: 10n ** 9n, rawFiles: raw, outputs: [f('index.html', 3_000), f('d1.tpk', 2_000)], report, prices: { bnb: 600 } });
  assert.equal(r.mode, 'delta');
  assert.equal(r.rawCount, 1);
});

test('本地钱包：按链签 legacy 交易、经 eth_sendRawTransaction 发出', async () => {
  const w = Wallet.createRandom();
  const sent = [];
  const ctx = { chainId: 196, rpc: { call: async (m, p) => {
    if (m === 'eth_getTransactionCount') return '0x5';
    if (m === 'eth_gasPrice') return '0x3b9aca00';
    if (m === 'eth_estimateGas') return '0x5208';
    if (m === 'eth_sendRawTransaction') { sent.push(p[0]); return '0x'; }
    throw new Error(m);
  } } };
  const kw = keyWallet(ctx, w.privateKey.slice(2)); // 不带 0x 也认
  assert.equal(kw.address, w.address);
  assert.equal(await kw.request({ method: 'eth_chainId' }), '0xc4');
  const hash = await kw.request({ method: 'eth_sendTransaction', params: [{ from: w.address, to: '0x6acf9e40122a37e8a43eb594efab2b1752158625', value: '0x10', gas: '0x5208' }] });
  const tx = Transaction.from(sent[0]);
  assert.equal(tx.hash, hash);
  assert.equal(tx.from, w.address);
  assert.equal(tx.chainId, 196n);
  assert.equal(tx.nonce, 5);
  assert.equal(tx.value, 16n);
  await assert.rejects(kw.request({ method: 'personal_sign', params: [] }), /unsupported/);
});

test('临时钥匙：0600 存盘、记下主钱包、退款后删除', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tpk-keys-'));
  const ks = fileKeyStore({ dir, holder: '0xabc' });
  assert.equal(ks.load(196), null);
  ks.save(196, '0x' + '11'.repeat(32));
  const file = path.join(dir, 'operator-196.json');
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(ks.load(196), '0x' + '11'.repeat(32));
  assert.equal(fileKeyStore({ dir }).holderOf(196), '0xabc');
  ks.clear(196);
  assert.equal(fs.existsSync(file), false);
  fs.rmSync(dir, { recursive: true });
});

test('整体重打：基准里的延后卷不再强制渲染段带延后支持（重打后再打零变化）', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tpk-relazy-'));
  // 基准：有延后卷的站点（fixture-lazy）；新内容：没有延后卷的小站（fixture-site）→ 过期内容多，整体重打
  const baseOut = path.join(tmp, 'base');
  await pack(path.join(root, 'test/fixture-lazy'), baseOut, { strategy: 'speed', lazyTextMin: 0, lazyStoredMin: 0 });
  const base = baseFromDir(baseOut);
  assert.ok(base.groups.some((g) => g[1] & G_LAZY && !g[2]), '基准应有延后卷');
  const a = path.join(tmp, 'a');
  const { report } = await pack(path.join(root, 'test/fixture-site'), a, { base });
  assert.equal(report.incremental.mode, 'full');
  const bootOf = (dir) => {
    const g0 = fs.readFileSync(path.join(dir, 'g0.tpk'));
    return new TextDecoder().decode(extractAll(new Uint8Array(gunzipSync(g0))).get('.tpk-boot.js'));
  };
  assert.ok(!bootOf(a).includes(LAZY_RUNTIME_MARK), '整体重打的渲染段不应带延后支持');
  // 以重打结果为基准再打同样内容：不应再有变化
  const b = path.join(tmp, 'b');
  const r2 = await pack(path.join(root, 'test/fixture-site'), b, { base: baseFromDir(a) });
  assert.equal(r2.report.incremental.mode, 'same');
  fs.rmSync(tmp, { recursive: true });
});

test('浏览器授权桥：口令、持有人校验、请求转发与拒签、事件增量下发', async () => {
  const { startWalletBridge } = await import('../packages/core/src/wallet-bridge.mjs');
  const holder = '0x' + 'ab'.repeat(20);
  const b = await startWalletBridge({ info: { site: '1.2.344', chainName: 'X Layer', currency: 'OKB', operator: '0x' + '11'.repeat(20), ttlHours: 2, files: 3, txs: 5, fee: { wei: 10n } }, accept: async (a) => (a.toLowerCase() === holder ? null : '请切换到持有人钱包') });
  const base = b.url.split('?')[0], t = new URL(b.url).searchParams.get('t');
  // 每个标签页一个 sid；默认是主标签页 A
  const tab = (sid) => (p, body, q = '') => fetch(base.replace(/\/$/, '') + p + '?t=' + t + '&sid=' + sid + q, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, sid }) } : {}).then((r) => r.json());
  const api = tab('A'), other = tab('B');
  try {
    assert.equal((await fetch(base + '?t=wrong')).status, 403, '没有口令不给页面');
    const html = await (await fetch(b.url)).text();
    assert.match(html, /<title>TapePack · 钱包授权<\/title>/);
    assert.match(html, /font-family:'Archivo'.*data:font\/woff2;base64,/s, '字体随页面内嵌，不请求第三方');
    assert.ok(!/fonts\.googleapis|https?:\/\/(?!127\.0\.0\.1)[\w.-]+\/[\w./-]*\.(css|js|woff2)/.test(html), '页面不引用外部资源');
    assert.equal((await api('/api/state')).info.fee.wei, '10', 'bigint 转成字符串');
    assert.equal((await api('/api/connect', { account: '0x' + 'cd'.repeat(20), chainId: '0xc4' })).ok, false, '非持有人不放行');
    assert.equal((await api('/api/connect', { account: holder, chainId: '0xc4' })).ok, true);
    assert.equal(await b.connected, holder);
    // 同一授权页开在第二个标签页：连不上、看不到待签请求（防止同一笔被签两次）
    const second = await other('/api/connect', { account: holder, chainId: '0xc4' });
    assert.equal(second.ok, false);
    assert.equal(second.tab, 'other');
    // 已报过的链 id 直接答，不打扰钱包
    assert.equal(await b.wallet.request({ method: 'eth_chainId' }), '0xc4');
    await assert.rejects(b.wallet.request({ method: 'eth_sign', params: [] }), /unsupported/);
    // 签名请求 → 页面拿到 → 交回结果
    b.event({ t: 'operator:fund', address: '0x' + '11'.repeat(20), amount: 16n });
    const sent = b.wallet.request({ method: 'eth_sendTransaction', params: [{ from: holder, to: '0x' + '11'.repeat(20), value: '0x10' }] });
    const st = await api('/api/state');
    assert.equal(st.pending.method, 'eth_sendTransaction');
    const stB = await other('/api/state');
    assert.equal(stB.pending, null, '第二个标签页拿不到待签请求');
    assert.equal(stB.tab, 'other');
    assert.equal((await other('/api/result', { id: st.pending.id, result: '0xdup' })).ok, false, '第二个标签页交回的结果不算');
    assert.deepEqual(st.events, [{ t: 'operator:fund', address: '0x' + '11'.repeat(20), amount: '16' }]);
    await api('/api/result', { id: st.pending.id, result: '0xhash' });
    assert.equal(await sent, '0xhash');
    // 事件只发新增的
    b.event({ t: 'operator:funded', hash: '0xhash' });
    const inc = await api('/api/state', null, '&since=1');
    assert.equal(inc.info, undefined, '增量拉取不再带 info');
    assert.deepEqual(inc.events.map((e) => e.t), ['operator:funded']);
    // 拒签 → 带错误码抛出
    const rej = assert.rejects(b.wallet.request({ method: 'eth_sendTransaction', params: [{ from: holder, to: '0x' + '22'.repeat(20) }] }), (e) => e.code === 4001);
    const st2 = await api('/api/state');
    await api('/api/result', { id: st2.pending.id, error: { code: 4001, message: 'User rejected' } });
    await rej;
    assert.equal((await api('/api/state')).pending, null);
    b.fail('钱包拒绝了签名', { rejected: true });
    assert.deepEqual((await api('/api/state')).error, { message: '钱包拒绝了签名', rejected: true });
  } finally { await b.close(); }
});

test('退款失败自动重试：失败几次后成功；全部失败才抛出', async () => {
  const { retryRefund } = await import('../packages/core/src/onchain.mjs');
  let n = 0;
  const events = [];
  const flaky = async () => { n++; if (n < 3) throw new Error('nonce too low'); return { refunded: 5n, hash: '0xok' }; };
  const r = await retryRefund({ onEvent: (e) => events.push(e) }, { delays: [0, 1, 1, 1], refund: flaky });
  assert.equal(r.hash, '0xok');
  assert.equal(n, 3);
  assert.deepEqual(events.map((e) => [e.t, e.attempt]), [['refund:retry', 1], ['refund:retry', 2]]);
  await assert.rejects(retryRefund({}, { delays: [0, 1], refund: async () => { throw new Error('down'); } }), /down/);
});

test('本机锁：同一条链同时只允许一个部署；持锁进程不在了就接手', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tpk-lock-'));
  const ks = fileKeyStore({ dir });
  const unlock = ks.lock(196);
  // 另一个进程持锁：用一个活着的别的进程号模拟（父进程）
  fs.writeFileSync(path.join(dir, 'operator-196.lock'), JSON.stringify({ pid: process.ppid, at: 'x' }));
  assert.throws(() => fileKeyStore({ dir }).lock(196), (e) => e.code === 'OPERATOR_LOCKED');
  // 持锁进程已不在（过期锁）：接手
  fs.writeFileSync(path.join(dir, 'operator-196.lock'), JSON.stringify({ pid: 2 ** 22 + 12345, at: 'x' }));
  const unlock2 = fileKeyStore({ dir }).lock(196);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'operator-196.lock'), 'utf8')).pid, process.pid);
  unlock2();
  assert.equal(fs.existsSync(path.join(dir, 'operator-196.lock')), false, '解锁后删除锁文件');
  // 不同链互不影响
  const u1 = ks.lock(196), u2 = ks.lock(56);
  u1(); u2(); unlock();
  fs.rmSync(dir, { recursive: true });
});

// 模拟链节点：按合约地址返回 latestRoundData() 的编码结果（price 为 8 位小数的整数；null = 调用失败）
const roundData = (answer, updatedAt) => '0x' + [1n, BigInt.asUintN(256, answer), BigInt(updatedAt), BigInt(updatedAt), 1n].map((v) => v.toString(16).padStart(64, '0')).join('');
const fakeCtx = (byFeed) => ({ rpc: { call: async (m, [tx]) => {
  const r = byFeed[tx.to.toLowerCase()];
  if (m !== 'eth_call' || r == null) throw new Error('execution reverted');
  return r;
} } });

test('链上预言机：读到价格；过旧 / 为 0 / 为负都不用；Base 第一个地址读不到改用第二个', async () => {
  const now = 1_800_000_000;
  const okb = ORACLES.xlayer.feeds[0].toLowerCase();
  assert.deepEqual(await oraclePrice('xlayer', { now, ctx: fakeCtx({ [okb]: roundData(11124110000n, now - 3312) }) }), { price: 111.2411, updatedAt: now - 3312, feed: ORACLES.xlayer.feeds[0] });
  assert.equal(await oraclePrice('xlayer', { now, ctx: fakeCtx({ [okb]: roundData(11124110000n, now - 27 * 3600) }) }), null, 'X Layer 超过 26 小时没更新算过旧');
  assert.equal(await oraclePrice('xlayer', { now, ctx: fakeCtx({ [okb]: roundData(0n, now) }) }), null);
  assert.equal(await oraclePrice('xlayer', { now, ctx: fakeCtx({ [okb]: roundData(-5n, now) }) }), null);
  assert.equal(await oraclePrice('bnb', { now, ctx: fakeCtx({ [ORACLES.bnb.feeds[0].toLowerCase()]: roundData(74400000000n, now - 2 * 3600) }) }), null, 'BNB 超过 1 小时没更新算过旧');
  const [b1, b2] = ORACLES.base.feeds.map((a) => a.toLowerCase());
  const r = await oraclePrice('base', { now, ctx: fakeCtx({ [b1]: null, [b2]: roundData(240584580000n, now - 60) }) });
  assert.equal(r.price, 2405.8458);
  assert.equal(r.feed, ORACLES.base.feeds[1]);
  assert.equal(await oraclePrice('base', { now, ctx: fakeCtx({}) }), null);
});

test('取价：预言机优先，读不到的链用交易所行情补，并记下来源', async () => {
  const now = Math.floor(Date.now() / 1000);
  const ctxFor = (k) => fakeCtx(k === 'xlayer' ? { [ORACLES.xlayer.feeds[0].toLowerCase()]: roundData(11100000000n, now - 60) } : {});
  let cexAsked = 0;
  const fetchImpl = (url) => { cexAsked++; return json(url.includes('coingecko') ? { binancecoin: { usd: 744 }, okb: { usd: 999 }, ethereum: { usd: 2406 } } : {}, url.includes('coingecko')); };
  const q = await fetchPriceQuotes({ ctxFor, fetchImpl });
  assert.deepEqual(q.prices, { xlayer: 111, bnb: 744, base: 2406 }, 'X Layer 用预言机（不被交易所的 999 覆盖），其余用行情');
  assert.deepEqual(q.sources, { xlayer: 'oracle', bnb: 'coingecko', base: 'coingecko' });
  // 三条链都从预言机读到时，不请求任何交易所
  cexAsked = 0;
  const all = (k) => fakeCtx({ [ORACLES[k].feeds[0].toLowerCase()]: roundData(10000000000n, now - 10) });
  const q2 = await fetchPriceQuotes({ ctxFor: all, fetchImpl });
  assert.deepEqual(q2.sources, { bnb: 'oracle', xlayer: 'oracle', base: 'oracle' });
  assert.equal(cexAsked, 0, '预言机都读到时不请求第三方网站');
});
