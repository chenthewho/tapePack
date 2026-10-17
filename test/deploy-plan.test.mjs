import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Interface, getBytes } from 'ethers';
import { buildDeployPlan, SELECTORS, REGISTRY_ABI } from '../packages/core/src/deploy-plan.mjs';
import { encodeTpk } from '../packages/core/src/tpk.mjs';

const asBytes = (x) => (typeof x === 'string' ? getBytes(x) : x);

const CONTAINER = '0x1234567890123456789012345678901234567890';

test('选择器与 ABI 一致（keccak256 前 4 字节）', () => {
  const itf = new Interface(REGISTRY_ABI);
  for (const [name, sel] of Object.entries(SELECTORS)) {
    assert.equal(itf.getFunction(name).selector, sel, name);
  }
});

test('部署计划：calldata 可被 ABI 解回，分块与哈希正确', () => {
  // 50,000 字节 → 3 块（24k + 24k + 2k）
  const big = new Uint8Array(50_000).map((_, i) => (i * 7) & 0xff);
  const outputs = [
    { path: 'index.html', bytes: new TextEncoder().encode('<html>ok</html>') },
    { path: 'g0.tpk', bytes: big },
  ];
  const plan = buildDeployPlan(outputs, CONTAINER, { fallback: '/index.html' });

  assert.equal(plan.totals.bytes, 50_000 + outputs[0].bytes.length);
  const itf = new Interface(REGISTRY_ABI);
  const putCalls = plan.calls.filter((c) => c.op === 'putFile');
  const appCalls = plan.calls.filter((c) => c.op === 'appendChunk');
  assert.equal(putCalls.length, 2); // 每文件一个 putFile
  assert.equal(appCalls.length, 1 + 1); // g0.tpk 2 个续块，index.html 0 个

  // 解码校验：putFile
  const dec0 = itf.parseTransaction({ data: putCalls[1].data });
  assert.equal(dec0.name, 'putFile');
  assert.equal(dec0.args.container, CONTAINER);
  assert.equal(dec0.args.path, 'g0.tpk');
  assert.equal(dec0.args.contentType, 'application/octet-stream');
  assert.equal(dec0.args.sha256Hash, '0x' + createHash('sha256').update(big).digest('hex'));
  assert.equal(asBytes(dec0.args.data).length, 24_000);
  assert.deepEqual([...asBytes(dec0.args.data)], [...big.subarray(0, 24_000)]);

  // 解码校验：appendChunk 顺序与字节
  const a1 = itf.parseTransaction({ data: appCalls[0].data });
  assert.equal(a1.args.expectIndex, 1n);
  assert.equal(asBytes(a1.args.data).length, 24_000);
  const a2 = itf.parseTransaction({ data: appCalls[1].data });
  assert.equal(a2.args.expectIndex, 2n);
  assert.equal(asBytes(a2.args.data).length, 2_000);
  assert.deepEqual([...asBytes(a2.args.data)], [...big.subarray(48_000)]);

  // fallback
  const fb = plan.calls.find((c) => c.op === 'setFallback');
  assert.ok(fb);
  assert.equal(itf.parseTransaction({ data: fb.data }).args.fallbackPath, '/index.html');
});

test('超 8.4MB 单文件拒绝；坏容器地址拒绝', () => {
  const tooBig = new Uint8Array(24_000 * 350 + 1);
  assert.throws(() => buildDeployPlan([{ path: 'x.tpk', bytes: tooBig }], CONTAINER), /8.4MB/);
  assert.throws(() => buildDeployPlan([{ path: 'x', bytes: new Uint8Array(1) }], '0x123'), /container/);
});

test('tpk 产物 → 部署计划 端到端', () => {
  const arc = encodeTpk([{ path: 'a.js', bytes: new TextEncoder().encode('console.log(1)') }]);
  const plan = buildDeployPlan([{ path: 'g1.tpk', bytes: arc }], CONTAINER);
  assert.equal(plan.calls.length, 1);
  assert.equal(plan.calls[0].op, 'putFile');
});

test('交易目标是 SiteRegistry（不是容器）：to 取自 opts.registry', () => {
  const REG = '0xd6efb7adcc9c83dc4924ad56f6a8e4e969b9adb6';
  const plan = buildDeployPlan([{ path: 'index.html', bytes: new Uint8Array(10) }], CONTAINER, { fallback: 'index.html', registry: REG });
  assert.ok(plan.calls.length >= 2 && plan.calls.every((c) => c.to === REG));
  assert.ok(plan.calls.every((c) => c.to.toLowerCase() !== CONTAINER.toLowerCase()));
});
