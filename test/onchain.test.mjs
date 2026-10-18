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
