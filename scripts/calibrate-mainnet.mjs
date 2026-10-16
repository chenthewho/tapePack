// 主网只读校准：SiteRegistry 的 FileSet/FileAppended 事件 → 交易回执 → 每 gas/字节 实测。
// 只读操作，不花任何 gas。公共节点对 eth_getLogs 限制各不相同，依次尝试。
//
//   node scripts/calibrate-mainnet.mjs [--blocks 5000] [--samples 20]

import { createHash } from 'node:crypto';

const RPCS = {
  logs: 'https://bsc-rpc.publicnode.com',      // 免费 getLogs（仅最近约 1 万块）
  receipts: 'https://bsc-dataseed.bnbchain.org', // 回执（历史可用）
};
const REGISTRY = '0xd006ffdd5ae313b17729621a00999cd3c71ce5e6';
const TOPIC = {
  FileSet: '0x13b9b0f05b22c496a9d9a29e7041c56c04670dc98ab327448870f18eb07b6773',
  FileAppended: null, // 未知签名，从事件里推断
};

const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? Number(process.argv[i + 1]) : d; };
const BLOCKS = arg('--blocks', 5000);
const SAMPLES = arg('--samples', 20);

async function rpc(url, method, params) {
  const r = await fetch(url, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const j = await r.json();
  if (j.error) throw new Error(`${url} ${method}: ${JSON.stringify(j.error).slice(0, 200)}`);
  return j.result;
}

const hexToAscii = (h) => Buffer.from(h.slice(2), 'hex').toString('utf8');

async function main() {
  // 1) 日志与回执分别走各自可用的公共节点
  const latest = parseInt(await rpc(RPCS.receipts, 'eth_blockNumber', []), 16);
  console.log(`latest block: ${latest}`);
  let logs = null;
  try {
    logs = await rpc(RPCS.logs, 'eth_getLogs', [{
      address: REGISTRY, topics: [TOPIC.FileSet],
      fromBlock: '0x' + (latest - BLOCKS).toString(16), toBlock: 'latest',
    }]);
    console.log(`${RPCS.logs}: getLogs OK, ${logs.length} FileSet 事件`);
  } catch (e) {
    console.log(`${RPCS.logs}: ${e.message.slice(0, 120)}`);
    return;
  }
  const okRpc = RPCS.receipts;

  // 2) 事件里除 FileSet 外还有哪些（找 FileAppended 的 topic）
  const allTopics = new Map();
  for (const l of logs.slice(0, 200)) for (const t of l.topics) allTopics.set(t, (allTopics.get(t) || 0) + 1);
  console.log('topic 频次（前 8）:', [...allTopics.entries()].filter(([t]) => t !== TOPIC.FileSet).slice(0, 8));

  // 3) 抽样交易：gasUsed vs 输入字节
  const byTx = new Map();
  for (const l of logs) byTx.set(l.transactionHash, (byTx.get(l.transactionHash) || 0) + 1);
  const txs = [...byTx.keys()].slice(0, SAMPLES);
  const rows = [];
  for (const h of txs) {
    try {
      const [rc, tx] = await Promise.all([
        rpc(okRpc, 'eth_getTransactionReceipt', [h]),
        rpc(okRpc, 'eth_getTransactionByHash', [h]),
      ]);
      const input = (tx.input.length - 2) / 2;
      // 事件参数：path(string), chunkIndex(uint32), sha(bytes32), contentType(string) —— 非索引部分在 data
      const ev = logs.find((l) => l.transactionHash === h);
      let pathLen = null, ctLen = null, chunkIdx = null;
      try {
        const d = ev.data.slice(2);
        // FileSet(address indexed, string indexed path?, ...) —— path 是 indexed 的话在 topics；按 SPEC 事件签名 FileSet(address,string,uint32,bytes32,string)
        // topics[1]=path(string 编码为 keccak？不，string indexed 存 raw keccak)。这里按 data 解：offset0=path, chunkIndex, sha, offset3=contentType
        const word = (i) => BigInt('0x' + d.slice(i * 64, (i + 1) * 64));
        const off0 = Number(word(0)), off3 = Number(word(3));
        pathLen = Number(word(off0 / 32));
        chunkIdx = Number(word(1));
        ctLen = Number(word(off3 / 32 + off3 % 32 ? 0 : 0)) || null; // 粗略
      } catch {}
      rows.push({ h, gasUsed: parseInt(rc.gasUsed, 16), inputBytes: input, fileSetEvents: byTx.get(h), chunkIdx, pathLen });
    } catch (e) { rows.push({ h, err: e.message.slice(0, 80) }); }
  }
  console.table(rows.map((r) => ({ ...r, h: r.h.slice(0, 14) + '…', gasPerInputByte: r.gasUsed && r.inputBytes ? (r.gasUsed / r.inputBytes).toFixed(1) : '?' })));

  // 4) 汇总
  const good = rows.filter((r) => r.gasUsed && r.inputBytes > 500);
  if (good.length) {
    const avg = good.reduce((s, r) => s + r.gasUsed / r.inputBytes, 0) / good.length;
    console.log(`\n样本 ${good.length} 笔：平均 gas/输入字节 ≈ ${avg.toFixed(1)}（含交易基础与路径等杂项）`);
    console.log(`对照模型：216 gas/字节（200 代码 + 16 calldata）+ 每块 32K + 每调用 ~45K`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
