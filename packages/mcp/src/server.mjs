#!/usr/bin/env node
// @tapepack/mcp —— TapePack 的 MCP Server（stdio）。
// 面向 AI 构建器（TapeCode 等）：在「生成 → 压缩 → 上链」流水线中调用。
// 部署（tapepack_deploy）不碰主钱包私钥：本机生成临时钱包，在浏览器打开授权页，持有人用浏览器钱包确认
// 充值与授权后，临时钱包在后台上传（tapepack_deploy_status 查进度）。CI 可在 env 里设 TAPEPACK_PRIVATE_KEY 代替浏览器。
//
//   npx tapepack-mcp            # stdio
// 工具：
//   tapepack_compress  压缩站点目录 → TapePack 产物 + 报告
//   tapepack_estimate  多链费用估算（BNB / X Layer / Base）
//   tapepack_inspect   盘点链上站点（名字 / 容器地址 / #ID@编号）
//   tapepack_diff      本地产物 vs 链上现状 → 最小增量更新计划（给 srcDir 时附服务费）
//   tapepack_sites     钱包地址 → 持有的站点（用户不记得站点名时让他挑）
//   tapepack_deploy    压缩 + 上链：不带 confirm 报价（链上已有档案时给增量 / 整体两种方案），confirm=true 打开浏览器授权并在后台上传
//   tapepack_deploy_status  部署进度 / 结果
//   tapepack_refund    退回上次中断留在临时钱包的余额

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
// @tapepack/core 的入口带 Node 专属依赖（fs/path），MCP 场景直接具名导入各模块
import { pack as doPack, readSite, outputsFromDir, baseFromDir } from '@tapepack/core/src/pack.mjs';
import { compareChains } from '@tapepack/core/src/estimate.mjs';
import { buildDeployPlan } from '@tapepack/core/src/deploy-plan.mjs';
import { CHAINS, chainById } from '@tapepack/core/src/chains.mjs';
import { inspectSite, diffSite } from '@tapepack/core/src/chain-read.mjs';
import { quoteFee, feeJson, feeCall, quoteDeploy, quoteChoices, choiceJson, quoteJson, runDeploy, deployViaBrowser, keyWallet, refundLeftover, listSites } from '@tapepack/core/src/deploy-run.mjs';

// 给 agent 的整体流程（MCP initialize 时下发）：信息都在对话里，浏览器只做钱包授权
const INSTRUCTIONS = [
  'TapePack：把静态站点压缩后部署到 DeWEB（TapeOut）链上站点，上链费用随压缩比下降。',
  '用户要「打包上链 / 部署」时按这个顺序，每一步的信息都在对话里展示：',
  '1. 站点名（如 1.2.344 或 1.2.344.tape）必须由用户提供或确认，不要猜，也不要用记忆里的旧值直接部署。用户没说时先问；用户不记得就请他给持有站点的钱包地址（公开信息，不要私钥），用 tapepack_sites 列出他持有的站点让他选。',
  '2. 要上链的是构建产物目录（含 index.html，如 dist/）。项目需要构建（package.json 里有 build 脚本、Vite 等）就先构建，再把产物目录作为 siteDir；不确定是哪个目录时问用户。',
  '3. tapepack_deploy 不带 confirm 报价。链上已有档案时会给出「增量上传」和「整体重传」两种方案（choices）及推荐理由：把两种方案的上传量、链上费用、服务费、合计都告诉用户，让用户选。',
  '4. 用户选定并同意后，以 confirm=true、mode=用户选的方案 调用：会在用户浏览器打开授权页，用户用持有人钱包确认两笔（充值含服务费、授权临时钱包写入 2 小时）。把授权页地址和临时钱包地址告诉用户。',
  '5. 用 tapepack_deploy_status 跟进，把 message 转告用户，直到 done 或 failed。',
  '不要向用户索要私钥或助记词。',
].join('\n');
const server = new McpServer({ name: 'tapepack', version: '0.2.4' }, { instructions: INSTRUCTIONS });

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
  description: '对比本地 TapePack 产物与链上站点现状，产出最小上链更新集（putFile/appendChunk/removeFile 调用序列）。plan.calls 里的 data 为可直接发送的 calldata（to = 该链 SiteRegistry 地址，不是容器；容器在 calldata 第一个参数）。部署建议：若未做过 fallback，附 setFallback index.html。给 srcDir（源站点目录）时附 TapePack 服务费（节省额 × 20%，封顶 $2）与 serviceFeeCall：自行发送 calldata 时请在全部写完后一并发送。想一步部署并自动结算请用 tapepack_deploy。',
  inputSchema: { outDir: z.string(), site: z.string(), srcDir: z.string().optional().describe('源站点目录：用来计算服务费') },
}, async ({ outDir, site, srcDir }) => {
  try {
    const abs = safeDir(outDir, 'outDir');
    const outputs = outputsFromDir(abs);
    const d = await diffSite(outputs, String(site), { fallback: 'index.html' });
    let svc = null;
    if (srcDir && d.plan.calls.length) {
      const { chainContext, gasPriceOf } = await import('@tapepack/core/src/onchain.mjs');
      const chainKey = chainById(d.site.chainId).key;
      const report = fs.existsSync(path.join(abs, 'tpack-report.json')) ? JSON.parse(fs.readFileSync(path.join(abs, 'tpack-report.json'), 'utf8')) : null;
      const ctx = chainContext(chainKey);
      svc = await quoteFee({ chainKey, gasPrice: await gasPriceOf(ctx), rawFiles: readSite(safeDir(srcDir, 'srcDir')), outputs, report, ctx });
    }
    return ok({
      serviceFee: svc ? feeJson(svc) : (d.plan.calls.length ? { note: '传 srcDir（源站点目录）可算出本次服务费；用 tapepack_deploy 部署时自动报价并收取' } : null),
      serviceFeeCall: feeCall(svc),
      site: d.site,
      summary: { same: d.same.length, changed: d.changed.length, added: d.added.length, removed: d.removed.length, updateBytes: d.updateBytes, fullBytes: d.fullBytes, updateGas: d.planGas.gasTotal },
      detail: { changed: d.changed, added: d.added, removed: d.removed, keptDot: d.keptDot }, // keptDot：链上点目录文件（.well-known/ 等），别的程序直接读，不删
      plan: { calls: d.plan.calls, totals: d.plan.totals },
    });
  } catch (e) { return fail(e); }
});

server.registerTool('tapepack_sites', {
  title: '列出钱包持有的站点',
  description: '用户不记得站点名时用：给持有站点的钱包地址（公开信息，不需要私钥），列出它在 X Layer / BNB / Base 上持有的站点容器——站点名、链、状态（已公开·有效期 / 已开通未公开 / 未开通不能写入）。在对话里列给用户，让他选要部署到哪个（deployable 为 false 的不能写入）。只读链，首次约 40 秒（BNB 要逐个编号扫描），之后有缓存约 10 秒。',
  inputSchema: {
    owner: z.string().describe('钱包地址 0x…（用户提供）'),
    chains: z.array(z.enum(['xlayer', 'bnb', 'base'])).optional().describe('只查这些链（缺省三条都查）'),
  },
}, async ({ owner, chains }) => {
  try {
    if (!/^0x[0-9a-fA-F]{40}$/.test(String(owner).trim())) throw new Error('请给一个 0x 开头的 40 位十六进制钱包地址');
    const r = await listSites(String(owner).trim(), { chains });
    return ok({
      ...r,
      next: r.sites.length ? '把站点列表告诉用户，让他选要部署到哪个；选定后用 tapepack_deploy 报价' : '这个地址在三条链上都没有站点容器：确认地址，或到 TapeKit 先领取 / 开通一个站点',
    });
  } catch (e) { return fail(e); }
});

// 部署任务：浏览器授权要等用户在钱包里确认、上传要几分钟，放在后台跑，用 tapepack_deploy_status 查进度
const jobs = new Map();
let jobSeq = 0;
const usdText = (v) => (v == null ? '' : v < 0.01 ? '$' + Number(v.toPrecision(2)) : '$' + v.toFixed(2));
/** 给 agent 在对话里展示的一句话进度 */
function jobMessage(j) {
  if (j.status === 'waiting-wallet') {
    const want = j.wallet === 'signing' ? '钱包里确认' + (j.signing || '交易') : '用持有人钱包连接并确认充值与授权';
    return `等待在浏览器授权页${want}（授权给临时钱包 ${j.operator}）：${j.authUrl}`;
  }
  if (j.status === 'uploading') {
    const p = j.progress;
    return p ? `授权已生效，临时钱包写入中：${p.done} / ${p.total} 个文件（刚写完 ${p.path}）` : '授权已生效，临时钱包开始写入';
  }
  if (j.status === 'done') {
    const r = j.result;
    const fee = r.serviceFee ? `服务费 ${r.serviceFee.native} ${r.spent.currency}（${usdText(r.serviceFee.usd)}）` : '服务费免费';
    const done = `已上链：${r.url}（网关 ${r.gateway}）。${r.uploaded.length} 个文件，${r.txs} 笔交易，实际花费 ${r.spent.native} ${r.spent.currency}（${usdText(r.spent.usd)}，已含${fee}），读链复核${r.verified ? '通过' : '有不一致'}`;
    // 退款失败必须告诉用户：钱还在本机临时钱包里，用 tapepack_refund 退回
    const warn = [j.warning, r.refundFailed ? `余额没能自动退回——${r.refundHint}。请告诉用户，并在用户同意后调用 tapepack_refund` : ''].filter(Boolean);
    return warn.length ? `${done}。⚠ ${warn.join('；')}` : done;
  }
  if (j.status === 'failed') return '部署没有完成：' + j.error;
  return '准备中';
}
const jobView = (j) => ({
  jobId: j.id, status: j.status, message: jobMessage(j), ...(j.warning ? { warning: j.warning } : {}), site: j.site, chain: j.chain, authUrl: j.authUrl, operator: j.operator, holder: j.holder,
  progress: j.progress, events: j.events.slice(-15), ...(j.result ? { result: j.result } : {}), ...(j.error ? { error: j.error } : {}),
});

server.registerTool('tapepack_deploy', {
  title: '压缩并上链部署',
  description: '把站点构建产物压缩后部署到链上站点。site 必须是用户提供或确认过的站点名——不要猜；用户没说就先问，或请用户给钱包地址后用 tapepack_sites 列出他持有的站点让他选。siteDir 是构建产物目录（含 index.html，如 dist/），需要构建的项目先构建。'
    + '先不带 confirm 调用：返回报价——链上已有 TapePack 档案时给出两种方案 choices（incremental 增量上传：只传变化的文件，旧卷保留；full 整体重传：全部按最新格式重传并删除旧卷）及 recommended 与 reason，每种方案有上传量、链上费用、TapePack 服务费（节省额 × 20%，封顶 $2，节省不到 $0.10 或取不到实时币价时免费）与合计。'
    + '在对话里把方案告诉用户、让用户选；用户选定并同意后以 confirm=true、mode=所选方案 调用（不带 mode 按推荐方案）。'
    + 'confirm=true 时不需要私钥：本机生成临时钱包，自动在浏览器打开授权页（返回 authUrl 与临时钱包地址 operator，请转告用户）。浏览器只做钱包授权——持有人连接钱包并确认两笔：给临时钱包充值（含服务费）、授权它写入 2 小时；'
    + '报价、进度和结果都在对话里展示：拿到授权后临时钱包逐笔写入，写完转服务费、余额退回、读链复核。'
    + '这一步在后台进行，立即返回 jobId；用 tapepack_deploy_status 查进度（message 是可以直接转告用户的一句话），直到 status 为 done 或 failed。中断不收服务费，余额自动退回。'
    + '（无浏览器的 CI 环境可在 MCP 配置 env 里设 TAPEPACK_PRIVATE_KEY，confirm=true 时直接用它签名并等到完成。）',
  inputSchema: {
    siteDir: z.string().describe('构建产物目录（须含 index.html，如 dist/）'),
    site: z.string().describe('链上站点名（用户提供或确认的，如 1.2.344）；也可以是容器地址（另给 chain）'),
    chain: z.enum(['bnb', 'xlayer', 'base']).optional().describe('site 为容器地址时必填'),
    confirm: z.boolean().optional().describe('true = 用户已同意报价，开始部署（打开浏览器授权）；缺省只报价'),
    openBrowser: z.boolean().optional().describe('自动打开授权页（默认 true；false 时把 authUrl 交给用户手动打开）'),
    outDir: z.string().optional().describe('产物目录（缺省用临时目录）'),
    preset: z.enum(['fast', 'balanced', 'max']).optional(),
    strategy: z.enum(['auto', 'speed', 'gas']).optional(),
    mode: z.enum(['incremental', 'full']).optional().describe('incremental 增量上传 / full 整体重传（删除旧卷）；报价时给出 mode 就只报这一种，confirm 时按它部署'),
    full: z.boolean().optional().describe('同 mode=full（旧参数）'),
    removeLeftovers: z.boolean().optional().describe('删除链上有、本地没有的文件（点目录 .well-known/ 等除外）'),
  },
}, async ({ siteDir, site, chain, confirm, openBrowser, outDir, preset, strategy, mode, full, removeLeftovers }) => {
  try {
    const pk = process.env.TAPEPACK_PRIVATE_KEY;
    const from = pk ? keyWallet({ chainId: 0 }, pk).address : undefined;
    mode = full ? 'full' : mode;
    const params = {
      siteDir: safeDir(siteDir, 'siteDir'), site: String(site), chainKey: chain, from,
      outDir: outDir ? path.resolve(outDir) : undefined, preset, strategy, removeLeftovers: !!removeLeftovers,
    };
    if (!confirm && !mode) {
      // 报价：链上已有档案时两种方案都算，让用户在对话里选
      const ch = await quoteChoices(params);
      const keys = Object.keys(ch.choices);
      const first = ch.choices[keys[0]];
      const base = quoteJson(first);
      if (!first.plan.calls.length) return ok({ site: base.site, chain: base.chain, nothingToDo: true, message: '链上已是最新，无需上传' });
      return ok({
        site: base.site, chain: base.chain, container: base.container, holder: base.holder, ...(base.warning ? { warning: base.warning } : {}),
        priceLive: base.priceLive, recommended: ch.recommended, reason: ch.reason, ...(ch.unavailable ? { unavailable: ch.unavailable } : {}),
        choices: keys.map((k) => choiceJson(ch.choices[k], { recommended: k === ch.recommended })),
        deployed: false,
        next: keys.length > 1
          ? '把两种方案（上传量、链上费用、服务费、合计）和推荐理由告诉用户，让用户选；用户同意后以 confirm=true、mode=所选方案 再调用：会在浏览器打开授权页，由持有人钱包确认充值与授权'
          : '把报价告诉用户；用户同意后以 confirm=true 再调用：会在浏览器打开授权页，由持有人钱包确认充值与授权',
      });
    }
    const q = await quoteDeploy({ ...params, mode: mode || 'auto' });
    const quote = quoteJson(q);
    if (!q.plan.calls.length) return ok({ ...quote, nothingToDo: true, message: '链上已是最新，无需上传' });
    if (!confirm) {
      return ok({ ...quote, choice: choiceJson(q), deployed: false, next: '把报价告诉用户；用户同意后以 confirm=true、mode=' + q.mode + ' 再调用：会在浏览器打开授权页，由持有人钱包确认充值与授权' });
    }
    if (pk) {
      const r = await runDeploy(q, { privateKey: pk });
      return ok({ ...r, quote: { chainCost: quote.chainCost, serviceFee: quote.serviceFee } });
    }
    if ([...jobs.values()].some((j) => j.chain === q.ctx.key && (j.status === 'waiting-wallet' || j.status === 'uploading'))) {
      throw new Error(`${q.ctx.name} 上已有部署在进行（同一条链同时只能有一个临时钱包），用 tapepack_deploy_status 查看`);
    }
    const job = { id: String(++jobSeq), status: 'starting', site: quote.site, chain: q.ctx.key, events: [], progress: null, result: null, error: null };
    jobs.set(job.id, job);
    let urlReady;
    const gotUrl = new Promise((r) => { urlReady = r; });
    const note = (text) => job.events.push({ at: new Date().toISOString(), text });
    const j2 = (w, what) => { job.wallet = w; job.signing = what; };
    deployViaBrowser(q, {
      open: openBrowser !== false,
      onUrl: (url, operator) => { job.authUrl = url; job.operator = operator; job.status = 'waiting-wallet'; note('等待持有人在浏览器钱包里确认'); urlReady(); },
      onEvent: (e) => {
        if (e.t === 'operator:fund') { j2('signing', e.topUp ? '补充临时钱包余额' : '给临时钱包充值（含服务费）'); note(e.topUp ? '请求补充临时钱包余额' : '请求给临时钱包充值'); }
        else if (e.t === 'operator:funded') { j2(null); note('充值已到账'); }
        else if (e.t === 'operator:authorise') { j2('signing', '授权临时钱包写入 2 小时'); note('请求授权临时钱包'); }
        else if (e.t === 'operator:authorised') { job.status = 'uploading'; note('授权已生效，开始写入'); }
        else if (e.t === 'file') { job.status = 'uploading'; job.progress = { done: e.done, total: e.total, path: e.path }; }
        else if (e.t === 'fee:paid') note('服务费已支付 ' + e.hash);
        else if (e.t === 'refund') note('余额已退回');
        else if (e.t === 'refund:retry') note(`退款没成功（第 ${e.attempt} 次），稍后重试：${e.error}`);
        else if (e.t === 'refund:failed') note('退款重试后仍失败：' + e.error);
      },
    }).then((r) => {
      job.result = r; job.holder = r.holder;
      // 全部写完就算完成；复核不一致单独提醒（多半是节点没同步完）。失败说明按实际情况写，不要笼统说「余额已退回」
      job.status = r.completed ? 'done' : 'failed';
      if (!r.completed) job.error = '没有全部写完：' + (r.refundFailed ? r.refundHint : '临时钱包余额已退回') + '；重新部署会先与链上比对，只传剩下的文件';
      else if (!r.verified) job.warning = `读链复核有 ${(r.verifiedFiles || []).filter((v) => !v.ok).length} 个文件和本地不一致（多半是公共节点还没同步）：过一两分钟用 tapepack_deploy 再报价，显示「链上已是最新」就是成功`;
    }, (e) => { job.status = 'failed'; job.error = String(e.message || e); urlReady(); });
    await gotUrl;
    if (job.status === 'failed') throw new Error(job.error);
    return ok({
      ...jobView(job), quote,
      next: `已${openBrowser !== false ? '在浏览器打开' : '生成'}授权页：请用户用持有人钱包${quote.holder ? ' ' + quote.holder : ''}连接并确认充值与授权（授权给临时钱包 ${job.operator}）。浏览器只做授权；之后用 tapepack_deploy_status 查进度，把 message 转告用户。`,
    });
  } catch (e) { return fail(e); }
});

server.registerTool('tapepack_deploy_status', {
  title: '部署进度',
  description: '查看 tapepack_deploy 启动的部署任务：status 为 waiting-wallet（等持有人在浏览器钱包确认）/ uploading（临时钱包写入中，progress 为文件进度）/ done（完成，result 含花费、服务费、读链复核）/ failed（error 说明原因；余额已自动退回）。不给 jobId 时返回最近一个。',
  inputSchema: { jobId: z.string().optional() },
}, async ({ jobId }) => {
  try {
    const j = jobId ? jobs.get(String(jobId)) : [...jobs.values()].at(-1);
    if (!j) throw new Error(jobId ? '没有这个部署任务：' + jobId : '还没有部署任务');
    return ok(jobView(j));
  } catch (e) { return fail(e); }
});

server.registerTool('tapepack_refund', {
  title: '找回临时钱包余额',
  description: '上次部署中断（进程被杀等）时，余额可能留在本机临时钱包（~/.tapepack）。把它退回到当初充值的主钱包。',
  inputSchema: { chain: z.enum(['bnb', 'xlayer', 'base']), to: z.string().optional().describe('退回地址（缺省为当初充值的主钱包）') },
}, async ({ chain, to }) => {
  try {
    return ok(await refundLeftover({ chainKey: chain, to }));
  } catch (e) { return fail(e); }
});

const transport = new StdioServerTransport();
await server.connect(transport);
