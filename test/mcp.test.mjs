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

test('tools/list：四个工具齐备', async () => {
  await withClient(async (client) => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    assert.deepEqual(names, ['tapepack_compress', 'tapepack_diff', 'tapepack_estimate', 'tapepack_inspect']);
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
    try {
      const r = parse(await client.callTool({ name: 'tapepack_inspect', arguments: { site: '1.1242.tape' } }));
      assert.equal(r.name, '1.1242.tape');
      assert.ok(r.fileCount > 0);
      assert.ok(r.bytes > 0);
    } catch (e) {
      const text = e?.message || String(e);
      if (/fetch|network|ENOTFOUND|timeout/i.test(text)) return; // 网络不可达：跳过
      throw e;
    }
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
