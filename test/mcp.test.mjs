// MCP 冒烟测试：以 stdio 客户端拉起服务器，验证工具清单与关键调用。
// inspect 走真实主网读取（只读）；网络不可用时跳过该项。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function withClient(fn) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(root, 'packages/mcp/src/server.mjs')],
    stderr: 'ignore',
  });
  const client = new Client({ name: 'tapepack-test', version: '0.0.0' });
  await client.connect(transport);
  try { return await fn(client); } finally { await client.close(); }
}

const parse = (r) => JSON.parse(r.content[0].text);

test('tools/list：八个工具齐备；初始化时下发上链流程说明', async () => {
  await withClient(async (client) => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    assert.deepEqual(names, ['tapepack_compress', 'tapepack_deploy', 'tapepack_deploy_status', 'tapepack_diff', 'tapepack_estimate', 'tapepack_inspect', 'tapepack_refund', 'tapepack_sites']);
    const ins = client.getInstructions();
    assert.match(ins, /站点名.*必须由用户提供或确认，不要猜/);
    assert.match(ins, /tapepack_sites/);
    assert.match(ins, /增量上传.*整体重传/);
    const deploy = tools.find((t) => t.name === 'tapepack_deploy');
    assert.match(deploy.description, /不要猜/);
    assert.deepEqual(deploy.inputSchema.properties.mode.enum, ['incremental', 'full']);
  });
});

test('tapepack_sites：地址格式不对时直接报错（不读链）', async () => {
  await withClient(async (client) => {
    const r = await client.callTool({ name: 'tapepack_sites', arguments: { owner: '1.2.344' } });
    assert.equal(r.isError, true);
    assert.match(r.content[0].text, /钱包地址/);
  });
});

test('tapepack_deploy：缺源站点目录时报错，不花钱', async () => {
  await withClient(async (client) => {
    const r = await client.callTool({ name: 'tapepack_deploy', arguments: { siteDir: path.join(root, 'test/no-such-dir'), site: '1.2.344' } });
    assert.equal(r.isError, true);
    assert.match(r.content[0].text, /siteDir not found/);
  });
});

test('tapepack_compress：fixture 压缩并产出', async () => {
  const out = path.join(root, 'test/out-mcp');
  await withClient(async (client) => {
    const r = parse(await client.callTool({ name: 'tapepack_compress', arguments: { inputDir: path.join(root, 'test/fixture-site'), outDir: out, preset: 'fast' } }));
    assert.equal(r.tool, 'tapepack');
    assert.ok(r.output.bytes < r.input.bytes * 0.5, `应显著压缩: ${r.output.bytes} vs ${r.input.bytes}`);
    assert.ok(fs.existsSync(path.join(out, 'index.html')));
    assert.ok(fs.existsSync(path.join(out, 'tpack-report.json')));
  });
});

test('tapepack_inspect：读真实链上站点（网络可用时）', async () => {
  await withClient(async (client) => {
    const res = await client.callTool({ name: 'tapepack_inspect', arguments: { site: '1.1242.tape' } });
    // 网络不可达 / 公共节点凑不齐多数（内核的「可用节点不足」）：跳过，不算失败
    if (res.isError && /fetch|network|ENOTFOUND|timeout|可用节点不足|Not enough nodes/i.test(res.content[0].text)) return;
    const r = parse(res);
    assert.equal(r.name, '1.1242.tape');
    assert.ok(r.fileCount > 0);
    assert.ok(r.bytes > 0);
  });
});

test('tapepack_compress 增量：baseDir 为上次产物时只打变化文件（mode=delta）', async () => {
  const out1 = path.join(root, 'test/out-mcp-v1'), out2 = path.join(root, 'test/out-mcp-v2');
  const src2 = path.join(root, 'test/out-mcp-src2');
  fs.rmSync(src2, { recursive: true, force: true });
  fs.cpSync(path.join(root, 'test/fixture-site'), src2, { recursive: true });
  fs.appendFileSync(path.join(src2, 'page2.html'), '\n<p>mcp incremental</p>\n');
  await withClient(async (client) => {
    parse(await client.callTool({ name: 'tapepack_compress', arguments: { inputDir: path.join(root, 'test/fixture-site'), outDir: out1, preset: 'fast' } }));
    const r = parse(await client.callTool({ name: 'tapepack_compress', arguments: { inputDir: src2, outDir: out2, preset: 'fast', baseDir: out1 } }));
    assert.equal(r.incremental.mode, 'delta');
    assert.deepEqual(r.incremental.changed, ['page2.html']);
  });
  for (const d of [out1, out2, src2]) fs.rmSync(d, { recursive: true, force: true });
});

test('tapepack_estimate：源站点目录可估算（曾因 readSite 未导入而报错）', async () => {
  await withClient(async (client) => {
    const r = await client.callTool({ name: 'tapepack_estimate', arguments: { dir: path.join(root, 'test/fixture-site'), chains: ['xlayer'] } });
    const text = r.content[0].text;
    assert.ok(!/is not defined/.test(text), text);
    if (!r.isError) assert.equal(parse(r).mode, 'source-site');
  });
});

test('产物目录：deploy.html / .DS_Store 等不算上链文件（以清单为准）', async () => {
  const { pack, outputsFromDir } = await import('../packages/core/src/pack.mjs');
  const out = path.join(root, 'test/out-mcp-list');
  await pack(path.join(root, 'test/fixture-site'), out, { preset: 'fast' });
  fs.writeFileSync(path.join(out, 'deploy.html'), '<html>部署页</html>');
  fs.writeFileSync(path.join(out, '.DS_Store'), 'x');
  const names = outputsFromDir(out).map((o) => o.path).sort();
  const m = JSON.parse(fs.readFileSync(path.join(out, 'tpack-manifest.json'), 'utf8'));
  // 内嵌进入口的卷不是链上文件
  assert.deepEqual(names, [...m.entries, ...m.groups.filter((g) => !g.embedded).map((g) => g.path)].sort());
  assert.ok(!names.includes('deploy.html') && !names.includes('.DS_Store'));
  assert.ok(!m.groups.some((g) => g.embedded), 'auto：小站省钱优先，首屏卷不内嵌');
  // speed：首屏卷内嵌（多页进 tpk-base.js），内嵌的卷不是链上文件
  await pack(path.join(root, 'test/fixture-site'), out, { preset: 'fast', strategy: 'speed' });
  const m2 = JSON.parse(fs.readFileSync(path.join(out, 'tpack-manifest.json'), 'utf8'));
  assert.ok(m2.groups.some((g) => g.embedded) && m2.entries.includes('tpk-base.js'));
  assert.deepEqual(outputsFromDir(out).map((o) => o.path).sort(), [...m2.entries, ...m2.groups.filter((g) => !g.embedded).map((g) => g.path)].sort());
  fs.rmSync(out, { recursive: true, force: true });
});
