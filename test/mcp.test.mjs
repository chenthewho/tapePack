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
