// 档案装配编排（浏览器 / Node 共用，pack.mjs 与 web 的 pipeline.js 都走这里，保证产物一致）：
// 首屏分类 → 整体分卷或增量分层 → 小的首屏卷内嵌进入口。

import { buildOutputs, embedVolumes, BOOT_PATH, G_LAZY, LAZY_RUNTIME_MARK } from './assemble.mjs';
import { classifyLazy } from './firstscreen.mjs';
import { planDelta } from './incremental.mjs';

/**
 * @param {Array<{ path: string, bytes: Uint8Array }>} splitFiles 已优化、已分片、含渲染段的站点文件
 * @param {{ gzip, gunzip?, single?: boolean, base?: object | null, lazy?: boolean | Set<string>,
 *           embedMax?: number, lazyTextMin?: number, lazyStoredMin?: number }} opts
 *   single：整站内嵌进 index.html（不分延后卷、不做增量）
 *   base：现有档案（增量，见 incremental.planDelta）；lazy：false 关闭首屏分卷，Set 指定延后路径，缺省自动分类
 *   embedMax：入口内嵌首屏卷的总字节上限（0 = 不内嵌）
 * @returns {Promise<{ outputs: object[], groups: Array, embedded: object[], incremental: object | null, lazy: Set<string> }>}
 *   outputs：要上链的卷（不含入口、不含已内嵌的卷）；embedded：本次内嵌进入口的卷（校验用）
 */
export async function assembleArchive(splitFiles, opts) {
  const { gzip, gunzip, single = false } = opts;
  const lazy = single || opts.lazy === false ? new Set() : opts.lazy instanceof Set ? opts.lazy : classifyLazy(splitFiles);
  const sizes = { lazy, lazyTextMin: opts.lazyTextMin, lazyStoredMin: opts.lazyStoredMin };
  const incremental = opts.base && !single ? await planDelta(splitFiles, opts.base, { gzip, gunzip, ...sizes }) : null;
  const built = incremental && incremental.mode !== 'full' ? incremental : await buildOutputs(splitFiles, { gzip, ...sizes });
  const { outputs, groups, embedded } = embedVolumes(built.outputs, built.groups, { all: single, max: opts.embedMax });
  // 有延后卷就必须配带延后支持的渲染段（否则延后卷里的文件永远等不到）
  const boot = splitFiles.find((f) => f.path === BOOT_PATH);
  if (boot && groups.some((g) => g[1] & G_LAZY && !g[2]) && !new TextDecoder().decode(boot.bytes).includes(LAZY_RUNTIME_MARK)) {
    throw new Error('渲染段缺少延后卷支持：renderBootJs 需要 lazy: true（增量基准里有延后卷时）');
  }
  return { outputs, groups, embedded, incremental, lazy };
}
