// 服务费：只在网页版「连接钱包上传」时收，按「这次上传帮用户省下的链上费用」计——
//   服务费 = 节省额 × 20%，封顶 $2；节省额不到 $0.10 免费。服务费只从省下的钱里收（没省钱就不收）。
//   注意：小改动的增量更新，TapePack 本身可能比只传改动的原始文件更贵（入口每次重传），此时免费。
// 节省额 = 原样上传的估算费用 − 用 TapePack 上传的估算费用（同一条链、同一个 gas 价，同一套估算模型）：
//   - 首次 / 整体上传：原样 = 站点全部原始文件；TapePack = 全部上链产物（不论链上已有多少，重试不重复算）
//   - 增量更新（单独收费）：原样 = 变化文件的原始版本；TapePack = 增量卷 + 入口
// 收取方式：并进「给临时钱包充值」那一笔，全部文件写完后由临时钱包转给收款地址（不增加签名）；
// 中断 / 停止不收。nativeUsd 由调用方传入：网页版用实时币价（web/src/prices.js），取不到实时价时不收。

import { estimateGasForFiles } from './estimate.mjs';
import { SPLIT_SUFFIX, BOOT_PATH } from './assemble.mjs';

export const FEE_RATE_BP = 2000n;   // 20%（基点）
export const FEE_CAP_USD = 2;       // 封顶 $2
export const FEE_FREE_BELOW_USD = 0.1; // 节省额不到 $0.10 免费
/** 收款地址（三条链同一个；OKX 钱包里 X Layer 显示为 XKO… 前缀，即同一地址） */
export const FEE_TO = {
  bnb: '0x00b985276f4cd5af5022c200be761bb9c9d4d34b',
  xlayer: '0x00b985276f4cd5af5022c200be761bb9c9d4d34b',
  base: '0x00b985276f4cd5af5022c200be761bb9c9d4d34b',
};

const gasOf = (files) => BigInt(estimateGasForFiles(files.map((f) => ({ path: f.path, bytes: f.bytes }))).gasTotal);
const usd = (wei, price) => (Number(wei) / 1e18) * price;

/**
 * @param {object} p
 * @param {string} p.chainKey bnb / xlayer / base
 * @param {bigint} p.gasPrice 计划时的 gas 价（wei）
 * @param {number} p.nativeUsd 原生币美元价
 * @param {Array<{path, bytes}>} p.rawFiles 站点原始文件（剪枝前）
 * @param {Array<{path, bytes?, keep?}>} p.outputs 本次上链产物（含增量保留卷 keep，不计）
 * @param {{ mode: string, stats?: { changed?: string[] } } | null} [p.inc] 增量计划（assembleIncremental 结果）
 * @returns {{ mode: 'full'|'delta', rawCount: number, rawGas: bigint, packedGas: bigint, savedWei: bigint, savedUsd: number,
 *   feeWei: bigint, feeUsd: number, free: boolean, capped: boolean, to: string }}
 */
export function serviceFee({ chainKey, gasPrice, nativeUsd, rawFiles, outputs, inc = null }) {
  const delta = inc?.mode === 'delta';
  const upload = outputs.filter((o) => !o.keep && o.bytes);
  let rawSet = rawFiles;
  if (delta) {
    // 增量：变化文件（档案内路径）→ 对应的原始文件；分片还原成原文件，引导段不算（原样上传没有它）
    const byPath = new Map(rawFiles.map((f) => [f.path, f]));
    const names = new Set((inc.stats?.changed || []).map((p) => p.replace(new RegExp(SPLIT_SUFFIX.replace('.', '\\.') + '\\d+$'), '')).filter((p) => p !== BOOT_PATH));
    rawSet = [...names].map((p) => byPath.get(p)).filter(Boolean);
  }
  const rawGas = rawSet.length ? gasOf(rawSet) : 0n;
  const packedGas = upload.length ? gasOf(upload) : 0n;
  const savedWei = rawGas > packedGas ? (rawGas - packedGas) * gasPrice : 0n;
  const savedUsd = usd(savedWei, nativeUsd);
  const base = { mode: delta ? 'delta' : 'full', rawCount: rawSet.length, rawGas, packedGas, savedWei, savedUsd, to: FEE_TO[chainKey] };
  if (!base.to || savedUsd < FEE_FREE_BELOW_USD) return { ...base, feeWei: 0n, feeUsd: 0, free: true, capped: false };
  let feeWei = (savedWei * FEE_RATE_BP) / 10_000n;
  const capWei = BigInt(Math.floor((FEE_CAP_USD / nativeUsd) * 1e18));
  const capped = feeWei > capWei;
  if (capped) feeWei = capWei;
  return { ...base, feeWei, feeUsd: usd(feeWei, nativeUsd), free: false, capped };
}
