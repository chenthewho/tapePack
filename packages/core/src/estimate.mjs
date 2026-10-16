// 上链成本模型（Phase 0 版，待主网真实回执校准）。
//
// SiteRegistry 存储模型（tape:// SPEC v0.2）：
//   - 文件按 24,000B 分块，每块作为「分块合约」的代码存放 → 每字节 200 gas（Gcodedeposit）
//   - 交易 calldata 每非零字节 16 gas（压缩数据近似全非零，按 16 计）
//   - 每块一次合约创建 ≈ 32K gas；每次 putFile/appendChunk 调用的固定开销（路径/类型串、SSTORE 等）
//     按 putFile 60K、appendChunk 40K 估算
// 单文件上限 350 块（8.4MB），超出直接报错。

export const CHUNK_MAX = 24_000;
export const MAX_CHUNKS_PER_FILE = 350;
export const MAX_FILE_BYTES = CHUNK_MAX * MAX_CHUNKS_PER_FILE;

export function chunksFor(byteLen) {
  return Math.max(1, Math.ceil(byteLen / CHUNK_MAX));
}

/** 一组上链文件的 gas 估算。files: [{path, bytes}] */
export function estimateGasForFiles(files) {
  let bytes = 0, chunks = 0, calls = 0, overLimit = [];
  const perFile = files.map((f) => {
    if (f.bytes.length > MAX_FILE_BYTES) overLimit.push({ path: f.path, bytes: f.bytes.length });
    const c = chunksFor(f.bytes.length);
    bytes += f.bytes.length; chunks += c;
    calls += c; // putFile(首块) + appendChunk×(c-1) = c 次调用
    return { path: f.path, bytes: f.bytes.length, chunks: c };
  });
  const codeDeposit = BigInt(bytes) * 200n;
  const calldata = BigInt(bytes) * 16n + BigInt(files.length * 200); // 数据 + 路径/类型串粗估
  const creates = BigInt(chunks) * 32_000n;
  const callOverhead = BigInt(calls) * 45_000n; // putFile/appendChunk 平均
  const gasTotal = codeDeposit + calldata + creates + callOverhead;
  return {
    files: files.length, bytes, chunks, calls, perFile, overLimit,
    parts: { codeDeposit: codeDeposit.toString(), calldata: calldata.toString(), creates: creates.toString(), callOverhead: callOverhead.toString() },
    gasTotal: gasTotal.toString(),
    gasPerByteAvg: bytes ? (gasTotal / BigInt(bytes)).toString() : '0',
  };
}

/** gas → 费用。gasPrice 单位 gwei；nativePrice 为原生币美元价。 */
export function costOf(gasTotal, { gasPriceGwei = 1, nativePrice = 600 } = {}) {
  const gas = BigInt(gasTotal);
  // gas × gwei / 1e9 = 原生币数量；先乘 1000 取整再除回，避免浮点
  const native = (gas * BigInt(Math.round(gasPriceGwei * 1000))) / 10n ** 12n / 1000n;
  return {
    gas: gas.toString(),
    native: (Number(native * 10n ** 6n) / 1e6).toString(), // 原生币数量（字符串，6 位精度）
    usd: +(Number(native) * nativePrice).toFixed(2),
  };
}

export function estimateReport(files, opts = {}) {
  const est = estimateGasForFiles(files);
  const gasPrice = opts.gasPriceGwei ?? 1;
  const nativePrice = opts.nativePrice ?? 600;
  return { ...est, cost: costOf(est.gasTotal, { gasPriceGwei: gasPrice, nativePrice }), params: { gasPriceGwei: gasPrice, nativePrice } };
}
