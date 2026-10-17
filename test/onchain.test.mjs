import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INTERFACES as I, chainContext, OPERATOR_TTL, memoryKeyStore } from '../packages/core/src/onchain.mjs';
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
