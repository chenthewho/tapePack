// 密钥执行器（CI / 无钱包环境用）：逐笔发送部署计划并等回执。
// 断点续传按「文件」粒度：上链 fileInfo 的 sha 与目标一致即跳过该文件的全部调用。
// 浏览器场景请用 deploy-page.mjs 生成的部署页（钱包签名，不经过本模块）。

import { Wallet, JsonRpcProvider } from 'ethers';
import { buildDeployPlan } from './deploy-plan.mjs';
import { chainByKey } from './chains.mjs';

export async function deployWithKey(outputs, { container, chainKey = 'xlayer', privateKey, rpcUrl, onProgress = () => {} } = {}) {
  const chain = chainByKey(chainKey);
  if (!chain) throw new Error('unknown chain: ' + chainKey);
  const provider = new JsonRpcProvider(rpcUrl || chain.rpcs[0]);
  const wallet = new Wallet(privateKey.startsWith('0x') ? privateKey : '0x' + privateKey, provider);

  const plan = buildDeployPlan(outputs, container, { fallback: 'index.html', registry: chain.registry });
  const selFileInfo = '0x6c609107';
  const iface = (await import('ethers')).Interface;
  // fileInfo 现查：已完成（sha 一致）的文件跳过
  const registry = new (class {})();
  const files = [...new Set(plan.calls.filter((c) => c.op === 'putFile').map((c) => c.path))];
  const skip = new Set();
  for (const p of files) {
    try {
      const r = await provider.call({ to: chain.registry, data: encodeFileInfo(container, p, selFileInfo) });
      const sha = '0x' + r.slice(128, 192);
      const want = plan.calls.find((c) => c.op === 'putFile' && c.path === p)?.sha256;
      if (want && sha.toLowerCase() === want.toLowerCase()) { skip.add(p); onProgress({ op: 'skip', path: p }); }
    } catch { /* 读不到就当未部署 */ }
  }

  const results = [];
  for (const c of plan.calls) {
    if ((c.op === 'putFile' || c.op === 'appendChunk') && skip.has(c.path)) continue;
    const gas = await provider.estimateGas({ from: wallet.address, to: chain.registry, data: c.data })
      .then((g) => (g * 130n) / 100n)
      .catch(() => 8_000_000n); // 估不出（权限类 revert 等）就用宽松上限，让链上判定
    const tx = await wallet.sendTransaction({ to: chain.registry, data: c.data, gasLimit: gas });
    onProgress({ op: c.op, path: c.path, hash: tx.hash });
    const rc = await provider.waitForTransaction(tx.hash);
    const ok = rc.status === 1;
    results.push({ op: c.op, path: c.path, hash: tx.hash, ok, gasUsed: rc.gasUsed.toString() });
    if (!ok) {
      const err = new Error(`tx reverted: ${c.op} ${c.path} ${tx.hash}`);
      err.results = results;
      throw err;
    }
  }
  return { chain: chain.key, container, sent: results.length, skipped: [...skip], results };
}

function encodeFileInfo(container, p, sel) {
  const h = Buffer.from(p, 'utf8').toString('hex');
  const w = (n) => BigInt(n).toString(16).padStart(64, '0');
  return sel + container.slice(2).toLowerCase().padStart(64, '0') + w(0x40) + w(h.length / 2) + h.padEnd(Math.ceil(h.length / 64) * 64, '0');
}
