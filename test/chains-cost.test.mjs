import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chainCost, estimateGasForFiles, l1FeeWeiForHex } from '../packages/core/src/estimate.mjs';
import { CHAINS, chainByKey, nativeUsdOf } from '../packages/core/src/chains.mjs';

const files = [{ path: 'a.tpk', bytes: new Uint8Array(24_000) }, { path: 'index.html', bytes: new Uint8Array(2_000) }];
const est = estimateGasForFiles(files);

test('三链表：BNB/XLayer/Base 齐备，L2 带 oracle 地址', () => {
  assert.deepEqual(CHAINS.map((c) => c.key), ['bnb', 'xlayer', 'base']);
  assert.equal(chainByKey('base').isL2, true);
  assert.equal(chainByKey('bnb').isL2, false);
  assert.equal(chainByKey('xlayer').registry, chainByKey('base').registry); // 两条 L2 同地址
});

test('L1 链（BNB）：无 L1 数据费，USD 换算正确', () => {
  const r = chainCost(chainByKey('bnb'), est, { gasPriceGwei: 1, nativeUsd: 600 });
  assert.equal(r.l1DataNative, 0);
  assert.equal(r.l1FeeMode, 'l1-chain');
  // gas × 1gwei：execNative = gasTotal × 1e-9（精确 wei 换算）
  assert.ok(Math.abs(r.execNative - Number(BigInt(est.gasTotal)) * 1e-9) < 1e-15);
  assert.ok(Math.abs(r.totalUsd - r.execNative * 600) < 0.01);
});

test('L2 链（Base）：oracle 费用计入，L1 数据费 = 每笔 × 笔数', () => {
  const perCallWei = 10_000_000_000n; // 1e-8 ETH，2026-10 实测量级
  const r = chainCost(chainByKey('base'), est, { gasPriceGwei: 0.006, nativeUsd: 3500, l1FeeWeiPerCall: perCallWei });
  assert.equal(r.l1FeeMode, 'oracle');
  assert.ok(Math.abs(r.l1DataNative - Number(perCallWei * BigInt(est.calls)) / 1e18) < 1e-15);
  assert.ok(r.totalUsd > 0 && r.totalUsd > r.execNative * 3500 - 1e-9);
  assert.ok(Math.abs(r.totalUsd - (r.execNative + r.l1DataNative) * 3500) < 0.01);
});

test('L2 联网失败时按 0 计并标注 skipped（不虚造数字）', () => {
  const r = chainCost(chainByKey('xlayer'), est, { gasPriceGwei: 0.02, nativeUsd: 20 });
  assert.equal(r.l1FeeMode, 'skipped');
  assert.equal(r.l1DataNative, 0);
});

test('币价覆盖：参数 > 环境变量 > 兜底', () => {
  assert.equal(nativeUsdOf(chainByKey('bnb'), { bnb: 777 }), 777);
  process.env.TAPEPACK_BNB_USD = '888';
  assert.equal(nativeUsdOf(chainByKey('bnb'), {}), 888);
  delete process.env.TAPEPACK_BNB_USD;
  assert.equal(nativeUsdOf(chainByKey('bnb'), {}), chainByKey('bnb').nativeUsd);
});

test('L1 数据费线性模型：固定开销 + 每字节 × 字节数', () => {
  // Base 2026-10 实测量级：固定 ~2.5e-9 ETH，每字节 ~2.4e-11 ETH
  const rates = { mode: 'random-linear', fixedWei: 2_500_000_000n, perByteWei: 24_000_000_000n / 1000n };
  const fee24k = l1FeeWeiForHex(rates, '0x' + 'ab'.repeat(24_000));
  assert.equal(fee24k, 2_500_000_000n + (24_000_000_000n / 1000n) * 24_000n);
  assert.equal(l1FeeWeiForHex(null, '0x00'), 0n);
});
