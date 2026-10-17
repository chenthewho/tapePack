// @tapepack/mcp —— TapePack 的 MCP Server（stdio）。
// 面向 AI 构建器（TapeCode 等）：在「生成 → 压缩 → 上链」流水线中调用。
// 只读链 + 本地文件处理；不持有密钥，部署仅产出计划（签名交给持有者侧）。
//
//   npx tapepack-mcp            # stdio
// 工具：
//   tapepack_compress  压缩站点目录 → TapePack 产物 + 报告
//   tapepack_estimate  多链费用估算（BNB / X Layer / Base）
//   tapepack_inspect   盘点链上站点（名字 / 容器地址 / #ID@编号）
//   tapepack_diff      本地产物 vs 链上现状 → 最小增量更新计划

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
// @tapepack/core 的入口带 Node 专属依赖（fs/path），MCP 场景直接具名导入各模块
import { pack as doPack, readSite, outputsFromDir, baseFromDir } from '@tapepack/core/src/pack.mjs';
import { compareChains } from '@tapepack/core/src/estimate.mjs';
import { buildDeployPlan } from '@tapepack/core/src/deploy-plan.mjs';
import { CHAINS } from '@tapepack/core/src/chains.mjs';
import { inspectSite, diffSite } from '@tapepack/core/src/chain-read.mjs';

const server = new McpServer({ name: 'tapepack', version: '0.1.0' });

const ok = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj, null, 2) }] });
const fail = (e) => ({ content: [{ type: 'text', text: `ERROR: ${String(e && e.message || e)}` }], isError: true });

const safeDir = (d, what = 'dir') => {
  const abs = path.resolve(String(d));
  if (!fs.existsSync(abs)) throw new Error(`${what} not found: ${abs}`);
  return abs;
};

server.registerTool('tapepack_compress', {
  title: 'TapePack 压缩',
  description: '把静态站点目录压缩为 TapePack 产物（loader + .tpk 档案），返回体积/费用报告。preset: fast|balanced|max（默认 balanced；max 含有损图片，需显式 lossyWebp）。更新已上链的站点时传 baseSite（链上站点名）或 baseDir（上次产物目录）做增量：只把变化的文件打成增量卷，旧卷原样保留，报告 incremental 字段给出变化文件与增量卷大小；再用 tapepack_diff 得到只含变化文件的上链调用。',
  inputSchema: { inputDir: z.string().describe('源站点目录（须含 index.html）'), outDir: z.string().describe('产物输出目录'), preset: z.enum(['fast', 'balanced', 'max']).optional(), single: z.boolean().optional().describe('单文件内嵌模式：只产出一个 index.html'), lossyWebp: z.boolean().optional().describe('允许 png/jpg 转 WebP（有损）'), prune: z.boolean().optional().describe('剔除未被引用的文件（README、孤儿资源等；默认 true）'), baseSite: z.string().optional().describe('增量基准：链上站点名（如 1.2.344），读取其现有档案'), baseDir: z.string().optional().describe('增量基准：上次的产物目录'), strategy: z.enum(['auto', 'speed', 'gas']).optional().describe('加载策略：auto（默认）按多花的 gas 占整站比例为每个站点自动选——小站省钱优先、图片多的站点加载优先；speed 总是开加载提速；gas 都不开'), lazy: z.boolean().optional().describe('首屏分卷：图片 / 懒加载路由放进延后卷，首屏不等它们（false 关闭）'), embed: z.boolean().optional().describe('首屏档案内嵌进入口，打开时少读一次链（false 关闭）') },
}, async ({ inputDir, outDir, preset, single, lossyWebp, prune, baseSite, baseDir, strategy, lazy, embed }) => {
  try {
    // 基准须在 pack 清空输出目录之前读入（baseDir 可以就是 outDir）
    let base = null;
    if (baseDir) base = baseFromDir(safeDir(baseDir, 'baseDir'));
    else if (baseSite) {
      const { chainContext, chainKeyOf, resolveContainer, fetchBase } = await import('@tapepack/core/src/onchain.mjs');
      const ctx = chainContext(chainKeyOf(baseSite));
      base = await fetchBase(ctx, (await resolveContainer(ctx, baseSite)).container);
    }
    const { report } = await doPack(safeDir(inputDir, 'inputDir'), path.resolve(outDir), {
      preset: preset || 'balanced', single: !!single, lossyImageAsWebp: !!lossyWebp, prune: prune !== false, base,
      strategy: strategy || 'auto', lazy: lazy === false ? false : undefined, embedMax: embed === false ? 0 : undefined,
    });
    return ok(report);
  } catch (e) { return fail(e); }
});

server.registerTool('tapepack_estimate', {
  title: '多链上链费用估算',
  description: '估算目录（源站点或 TapePack 产物）在 BNB / X Layer / Base 三链的上链费用。gasPrice 与 L2 L1 数据费实时查链；币价可用 nativeUsd 覆盖（默认内置快照）。',
  inputSchema: { dir: z.string(), chains: z.array(z.enum(['bnb', 'xlayer', 'base'])).optional(), nativeUsd: z.record(z.string(), z.number()).optional() },
}, async ({ dir, chains, nativeUsd }) => {
  try {
    const abs = safeDir(dir);
    const packed = fs.existsSync(path.join(abs, 'tpack-manifest.json'));
    const files = packed
      ? outputsFromDir(abs).filter((o) => !o.keep) // 以清单为准（不含 deploy.html 等）；增量保留卷链上已有、不计费用
      : readSite(abs);
    const list = (chains && chains.length ? CHAINS.filter((c) => chains.includes(c.key)) : CHAINS);
    const callDatas = buildDeployPlan(files, '0x0000000000000000000000000000000000000001').calls.map((c) => c.data);
    const rows = await compareChains(files, { chains: list, nativeUsd: nativeUsd || {}, callDatas });
    return ok({ dir: abs, mode: packed ? 'tapepack-output' : 'source-site', inputBytes: files.reduce((s, f) => s + f.bytes.length, 0), chains: rows });
  } catch (e) { return fail(e); }
});

server.registerTool('tapepack_inspect', {
  title: '盘点链上站点',
  description: '读取 DeWEB 链上站点现状：文件清单、大小、SHA-256、更新时间、当前 gas 估算。site 支持链上名字（如 4246.0 或 1.2.344）、容器地址、处理器合约#ID。',
  inputSchema: { site: z.string() },
}, async ({ site }) => {
  try {
    const r = await inspectSite(String(site));
    return ok({ name: r.name, container: r.container, chainId: r.chainId, fallback: r.fallback, fileCount: r.fileCount, bytes: r.bytes, gas: r.gasEstimate.gasTotal, files: r.files });
  } catch (e) { return fail(e); }
});

server.registerTool('tapepack_diff', {
  title: '增量更新计划',
  description: '对比本地 TapePack 产物与链上站点现状，产出最小上链更新集（putFile/appendChunk/removeFile 调用序列）。plan.calls 里的 data 为可直接发送的 calldata（to = 该链 SiteRegistry 地址，不是容器；容器在 calldata 第一个参数）。部署建议：若未做过 fallback，附 setFallback index.html。',
  inputSchema: { outDir: z.string(), site: z.string() },
}, async ({ outDir, site }) => {
  try {
    const abs = safeDir(outDir, 'outDir');
    const outputs = outputsFromDir(abs);
    const d = await diffSite(outputs, String(site), { fallback: 'index.html' });
    return ok({
      site: d.site,
      summary: { same: d.same.length, changed: d.changed.length, added: d.added.length, removed: d.removed.length, updateBytes: d.updateBytes, fullBytes: d.fullBytes, updateGas: d.planGas.gasTotal },
      detail: { changed: d.changed, added: d.added, removed: d.removed },
      plan: { calls: d.plan.calls, totals: d.plan.totals },
    });
  } catch (e) { return fail(e); }
});

const transport = new StdioServerTransport();
await server.connect(transport);
