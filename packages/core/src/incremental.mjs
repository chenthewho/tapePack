// 增量更新（分层追加，浏览器 / Node 共用）。
//
// 首次部署是最优的单层布局（g0 文本卷 + g1 存储卷）。之后每次更新：读现有档案，按 loader 的合入语义
// （卷序覆盖 + 删除清单）重建「站点当前有哪些文件」，与新版逐个比对，只把变化 / 新增的文件打成增量卷
// d<N>.tpk（文本，gzip）/ d<N>s.tpk（存储），删除的路径写进卷内 .tpk-del.txt；旧卷原样保留。
// 一次更新只需上传：增量卷 + loader 入口（卷表写在入口里）。
//
// 旧卷里被覆盖 / 删除的内容仍占链上空间（已付费、不再读取的「过期字节」）。过期占比超过一半、
// 或增量卷超过 8 个时改为整体重打（压实），旧增量卷成为可删除的多余文件。

import { sha256 } from 'ethers';
import { extractAll } from './tpk.mjs';
import { buildOutputs } from './assemble.mjs';

export const DEL_PATH = '.tpk-del.txt';
export const MAX_DELTAS = 8;
export const COMPACT_STALE_RATIO = 0.5;
const DELTA_NO = /^d(\d+)/;

/** 从 loader 入口（index.html / tpk-loader.js）文本中取卷表 G：[["g0.tpk",1],["g1.tpk",0],…] */
export function parseLoaderGroups(text) {
  const m = String(text).match(/\[\["[^"\\]+\.tpk",[01]\](?:,\["[^"\\]+\.tpk",[01]\])*\]/);
  return m ? JSON.parse(m[0]) : null;
}

const hashOf = (u8) => sha256(u8).toLowerCase();

/**
 * 按 loader 语义重建档案里的站点文件表（与引导段 ingest 一致：卷序依次合入，同名覆盖，.tpk-del.txt 删除）。
 * @param {Array<{ path: string, gz: boolean|number, bytes: Uint8Array }>} volumes 按卷表顺序
 * @param {{ gunzip: (u8: Uint8Array) => Promise<Uint8Array> }} io
 * @returns {Promise<{ files: Map<string, { sha: string, size: number, vol: string }>, totalBytes: number }>}
 *   totalBytes：各卷条目字节总和（含已被覆盖的过期内容）
 */
export async function archiveState(volumes, { gunzip }) {
  const files = new Map();
  let totalBytes = 0;
  const td = new TextDecoder();
  for (const v of volumes) {
    const inner = v.gz ? await gunzip(v.bytes) : v.bytes;
    for (const [p, b] of extractAll(inner)) {
      totalBytes += b.length;
      if (p === DEL_PATH) { for (const d of td.decode(b).split('\n')) if (d) files.delete(d); continue; }
      files.set(p, { sha: hashOf(b), size: b.length, vol: v.path });
    }
  }
  return { files, totalBytes };
}

/**
 * 增量计划。
 * @param {Array<{ path: string, bytes: Uint8Array }>} files 新版站点文件（已优化、已分片，含 loader 渲染段）
 * @param {{ groups: Array<[string, number]>, volumes: Array<{ path: string, gz: boolean|number, bytes: Uint8Array }> } | null} base
 *   现有档案（链上读取或上次产物目录）；null = 首次部署
 * @param {{ gzip, gunzip, maxDeltas?: number, staleRatio?: number }} io
 * @returns {Promise<{ mode: 'same'|'delta'|'full', reason?: string, outputs?: object[], groups?: Array<[string, number]>, stats?: object }>}
 *   same / delta：outputs = 保留的旧卷 + 新增量卷（即完整的档案层），groups 为新卷表；full：调用方整体重打
 */
export async function planDelta(files, base, io) {
  if (!base?.groups?.length || !base.volumes?.length) return { mode: 'full', reason: '没有可增量的现有档案' };
  const maxDeltas = io.maxDeltas ?? MAX_DELTAS, staleRatio = io.staleRatio ?? COMPACT_STALE_RATIO;
  const state = await archiveState(base.volumes, io);

  const changed = [], unchanged = [];
  for (const f of files) {
    const s = state.files.get(f.path);
    (s && s.size === f.bytes.length && s.sha === hashOf(f.bytes) ? unchanged : changed).push(f);
  }
  const now = new Set(files.map((f) => f.path));
  const removed = [...state.files.keys()].filter((p) => !now.has(p));
  const kept = base.volumes.map((v) => ({ path: v.path, bytes: v.bytes, group: v.gz ? 'text' : 'stored' }));
  const liveBytes = unchanged.reduce((s, f) => s + f.bytes.length, 0);
  const changedBytes = changed.reduce((s, f) => s + f.bytes.length, 0);
  const stats = {
    changed: changed.map((f) => f.path), removed, unchanged: unchanged.length,
    changedBytes, archiveBytes: state.totalBytes,
    stale: +((state.totalBytes - liveBytes) / Math.max(1, state.totalBytes + changedBytes)).toFixed(3),
  };
  if (!changed.length && !removed.length) return { mode: 'same', outputs: kept, groups: base.groups, stats };

  const deltaNos = [...new Set(base.groups.map((g) => (g[0].match(DELTA_NO) || [])[1]).filter(Boolean).map(Number))];
  if (deltaNos.length + 1 > maxDeltas) return { mode: 'full', reason: `已有 ${deltaNos.length} 个增量卷，整体重打（压实）`, stats };
  if (stats.stale > staleRatio) return { mode: 'full', reason: `过期内容将占 ${Math.round(stats.stale * 100)}%，整体重打（压实）`, stats };

  const n = (deltaNos.length ? Math.max(...deltaNos) : 0) + 1;
  // 删除清单放在增量卷最前（先删后加）
  const del = removed.length ? [{ path: DEL_PATH, bytes: new TextEncoder().encode(removed.join('\n')) }] : [];
  const { outputs, groups } = await buildOutputs([...del, ...changed], { gzip: io.gzip, names: { text: `d${n}`, stored: `d${n}s` } });
  stats.deltaBytes = outputs.reduce((s, o) => s + o.bytes.length, 0);
  stats.delta = n;
  return { mode: 'delta', outputs: [...kept, ...outputs], groups: [...base.groups, ...groups], stats };
}
