import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INTERFACES as I, chainContext, OPERATOR_TTL, memoryKeyStore, waitIdle, refundOperator, OPERATOR_BUSY } from '../packages/core/src/onchain.mjs';
import { SELECTORS } from '../packages/core/src/deploy-plan.mjs';

// 选择器以主网合约字节码 / 实测调用为准（2026-10-17 X Layer、BNB、Base 核对）
const EXPECT = {
  factory: { cpuCount: '0xa94da8a7', cpuAt: '0x4bc7cbbd' },
  cpu: { balanceOf: '0x70a08231', ownerOf: '0x6352211e', nextId: '0x61b8ce8c' },
  opener: { accountOf: '0x0c1905e5', isOpened: '0x8b508494' },
  binding: { isLive: '0xd6b062cd', paidUntil: '0x2110540f', isContainerLive: '0xdcca979e', containerPaidUntil: '0x9ebfd859' },
  registry: {
    setOperator: '0xc88cb026', canEdit: '0xbcfe519c', operatorOf: '0x636f35d3', operatorUntil: '0xc85cf62b',
    pathCount: '0xb554782b', pathsRange: '0xb056072c', fileInfo: '0x6c609107', fallbackPath: '0xa76c7713',
  },
};

test('上链 ABI 选择器与主网合约一致', () => {
  for (const [iface, fns] of Object.entries(EXPECT)) {
    for (const [fn, sel] of Object.entries(fns)) assert.equal(I[iface].getFunction(fn).selector, sel, `${iface}.${fn}`);
  }
  assert.deepEqual({ ...SELECTORS }, { putFile: '0xfab2ed82', appendChunk: '0xe2b51347', removeFile: '0x0a9c1871', setFallback: '0x4dc21ad0' });
});

test('链上下文：地址取自 TapeKit 内核配置，Base 才有 L1 费预言机', () => {
  const x = chainContext('xlayer'), b = chainContext('base'), n = chainContext('bnb');
  assert.equal(x.registry.toLowerCase(), '0xd6efb7adcc9c83dc4924ad56f6a8e4e969b9adb6');
  assert.equal(n.registry.toLowerCase(), '0xd006ffdd5ae313b17729621a00999cd3c71ce5e6');
  assert.equal(x.area, 2); assert.equal(b.area, 3); assert.equal(n.area, null);
  assert.ok(b.l1Oracle && !x.l1Oracle && !n.l1Oracle);
  assert.equal(OPERATOR_TTL, 7200); // 授权 2 小时（审计建议缩短窗口；TapeCode 为 24 小时）
});

test('临时钥匙存取按链隔离', () => {
  const k = memoryKeyStore();
  k.save(196, '0xaa'); k.save(56, '0xbb');
  assert.equal(k.load(196), '0xaa'); k.clear(196);
  assert.equal(k.load(196), null); assert.equal(k.load(56), '0xbb');
});

// 只模拟 nonce 查询：latest 每查一次 +1，直到追上 pending
const nonceCtx = (latest, pending, step = 1) => ({
  rpc: { call: async (m, [, tag]) => { assert.equal(m, 'eth_getTransactionCount'); if (tag === 'pending') return '0x' + pending.toString(16); const n = latest; latest = Math.min(pending, latest + step); return '0x' + n.toString(16); } },
});

test('waitIdle：没有排队交易立即返回；有排队等到落定；一直卡住按超时返回 false', async () => {
  assert.equal(await waitIdle(nonceCtx(5, 5), '0x1', { pollMs: 1 }), true);
  assert.equal(await waitIdle(nonceCtx(2, 5), '0x1', { pollMs: 1 }), true);
  assert.equal(await waitIdle(nonceCtx(2, 5, 0), '0x1', { pollMs: 1, timeoutMs: 20 }), false);
});

test('refundOperator：临时钱包还有交易在排队时不退款、不删钥匙，报 OPERATOR_BUSY', async () => {
  const keys = memoryKeyStore();
  keys.save(196, '0x' + '11'.repeat(32));
  await assert.rejects(refundOperator({ ctx: { chainId: 196, ...nonceCtx(2, 5, 0) }, keys, to: '0x' + '22'.repeat(20), idleMs: 20 }), (e) => e.code === OPERATOR_BUSY);
  assert.ok(await keys.load(196));
});

test('planUpload：删除链上多余文件时不删点开头目录（.well-known/ 等），单独报出 keptDot', async () => {
  const { planUpload, MULTICALL3 } = await import('../packages/core/src/onchain.mjs');
  const chain = new Map([ // 链上现状：旧档案卷 + 旧页面 + 两个点目录文件
    ['index.html', 10], ['old.js', 20], ['.well-known/tapeapi.json', 30], ['.flip/head.json', 40],
  ]);
  const paths = [...chain.keys()];
  const fileInfo = (p) => I.registry.encodeFunctionResult('fileInfo', [chain.get(p), 'application/octet-stream', '0x' + '11'.repeat(32), 0, 1]);
  const answer = (to, data) => {
    const sel = data.slice(0, 10);
    if (to.toLowerCase() === MULTICALL3.toLowerCase()) {
      const [calls] = I.multicall.decodeFunctionData('aggregate3', data);
      return I.multicall.encodeFunctionResult('aggregate3', [calls.map((c) => [true, fileInfo(I.registry.decodeFunctionData('fileInfo', c.callData)[1])])]);
    }
    if (sel === I.registry.getFunction('pathCount').selector) return I.registry.encodeFunctionResult('pathCount', [paths.length]);
    if (sel === I.registry.getFunction('pathsRange').selector) return I.registry.encodeFunctionResult('pathsRange', [paths]);
    if (sel === I.registry.getFunction('fallbackPath').selector) return I.registry.encodeFunctionResult('fallbackPath', ['index.html']);
    throw new Error('unexpected call ' + sel);
  };
  const fetchImpl = async (url, init) => {
    const { method, params } = JSON.parse(init.body);
    const result = method === 'eth_call' ? answer(params[0].to, params[0].data) : method === 'eth_gasPrice' ? '0x3b9aca00' : null;
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }));
  };
  const ctx = chainContext('xlayer', { rpcUrls: ['http://mock'], fetchImpl });
  const container = '0x' + '22'.repeat(20);
  const outputs = [{ path: 'index.html', bytes: new TextEncoder().encode('<!doctype html>') }];
  const plan = await planUpload(ctx, container, outputs, { removeLeftovers: true });
  assert.deepEqual(plan.leftovers, ['old.js']);
  assert.deepEqual(plan.keptDot.sort(), ['.flip/head.json', '.well-known/tapeapi.json']);
  const removes = plan.calls.filter((c) => c.op === 'removeFile').map((c) => c.path);
  assert.deepEqual(removes, ['old.js']);
});

test('外部读取迹象：tape-* 数据节点（注释里的示例不算）；点目录路径判断', async () => {
  const { tapeDataNodes, isDotPath } = await import('../packages/core/src/external.mjs');
  const enc = new TextEncoder();
  const html = '<!-- 只读 <script type="application/json" id="tape-…"> 节点 --><script type="application/json" id="tape-ads">{}</script>'
    + '<script type="application/json" id="ember-release">{}</script><script type=application/json id=tape-block>{}</script>';
  assert.deepEqual(tapeDataNodes([{ path: 'index.html', bytes: enc.encode(html) }, { path: 'a.js', bytes: enc.encode(html) }]),
    [{ path: 'index.html', ids: ['tape-ads', 'tape-block'] }]);
  assert.deepEqual(tapeDataNodes([{ path: 'index.html', bytes: enc.encode('<script type="application/json" id="cfg">{}</script>') }]), []);
  assert.equal(isDotPath('.well-known/x.json'), true);
  assert.equal(isDotPath('a/.flip/head.json'), true);
  assert.equal(isDotPath('./assets/app.js'), false);
  assert.equal(isDotPath('assets/app.v1.js'), false);
});
