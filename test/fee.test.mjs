import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serviceFee, FEE_TO } from '../packages/core/src/fee.mjs';
import { estimateGasForFiles } from '../packages/core/src/estimate.mjs';

const f = (path, n) => ({ path, bytes: new Uint8Array(n) });
const GWEI = 10n ** 9n;
// 原样 20 个 30KB 文件 vs 打包后 1 个 120KB 卷 + 入口
const raw = Array.from({ length: 20 }, (_, i) => f(`a${i}.js`, 30_000));
const out = [f('index.html', 3_000), f('g0.tpk', 120_000)];
const gas = (files) => BigInt(estimateGasForFiles(files).gasTotal);

test('服务费 = 节省额 × 20%；节省额按同一 gas 价、同一估算模型算', () => {
  const r = serviceFee({ chainKey: 'bnb', gasPrice: GWEI / 20n, nativeUsd: 600, rawFiles: raw, outputs: out }); // 0.05 gwei（BNB 实测量级）
  const saved = (gas(raw) - gas(out)) * (GWEI / 20n);
  assert.equal(r.mode, 'full');
  assert.equal(r.savedWei, saved);
  assert.equal(r.feeWei, saved / 5n);
  assert.equal(r.free, false);
  assert.equal(r.to, FEE_TO.bnb);
  assert.ok(r.feeUsd > 0 && r.feeUsd < 2);
});

test('封顶 $2；节省不到 $0.10 免费；没有节省（产物更大）也免费', () => {
  const big = serviceFee({ chainKey: 'bnb', gasPrice: 500n * GWEI, nativeUsd: 600, rawFiles: raw, outputs: out });
  assert.equal(big.capped, true);
  assert.ok(Math.abs(big.feeUsd - 2) < 1e-9);
  const tiny = serviceFee({ chainKey: 'xlayer', gasPrice: GWEI / 50n, nativeUsd: 20, rawFiles: raw, outputs: out });
  assert.equal(tiny.free, true);
  assert.equal(tiny.feeWei, 0n);
  const worse = serviceFee({ chainKey: 'bnb', gasPrice: 5n * GWEI, nativeUsd: 600, rawFiles: [f('a.js', 10)], outputs: out });
  assert.equal(worse.savedWei, 0n);
  assert.equal(worse.free, true);
});

test('增量更新单独计：原样 = 变化文件的原始版本（分片还原、引导段不算），产物 = 增量卷 + 入口（保留卷不计）', () => {
  const outputs = [{ path: 'g0.tpk', keep: true }, { path: 'g1.tpk', keep: true }, f('index.html', 3_000), f('d1.tpk', 20_000)];
  const inc = { mode: 'delta', stats: { changed: ['a1.js', 'a2.js', 'big.wasm.tpkpart0', 'big.wasm.tpkpart1', '.tpk-boot.js'] } };
  const rawFiles = [...raw, f('big.wasm', 9_000_000)];
  const r = serviceFee({ chainKey: 'base', gasPrice: GWEI, nativeUsd: 3500, rawFiles, outputs, inc });
  assert.equal(r.mode, 'delta');
  assert.equal(r.rawGas, gas([raw[1], raw[2], rawFiles[20]]));
  assert.equal(r.packedGas, gas([outputs[2], outputs[3]]));
});
