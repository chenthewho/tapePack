// tapepack CLI（Phase 0 极简版）：pack / estimate / plan
// 用法：
//   node cli.mjs pack <siteDir> <outDir>
//   node cli.mjs estimate <siteDir>
//   node cli.mjs plan <outDir> --container 0x...

import fs from 'node:fs';
import path from 'node:path';
import { pack, readSite } from './pack.mjs';
import { estimateReport } from './estimate.mjs';
import { buildDeployPlan, planToJson } from './deploy-plan.mjs';

const [cmd, a, b] = process.argv.slice(2);
const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

if (cmd === 'pack' && a && b) {
  const { report } = pack(a, b);
  console.log(JSON.stringify(report, null, 2));
} else if (cmd === 'estimate' && a) {
  const files = readSite(a);
  console.log(JSON.stringify(estimateReport(files.map((f) => ({ path: f.path, bytes: f.bytes }))), null, 2));
} else if (cmd === 'plan' && a) {
  const container = arg('--container');
  if (!container) throw new Error('--container required');
  const outputs = fs.readdirSync(a).filter((n) => !n.startsWith('tpack-')).map((n) => ({
    path: n, bytes: new Uint8Array(fs.readFileSync(path.join(a, n))),
  }));
  const plan = buildDeployPlan(outputs, container, { fallback: '/index.html' });
  console.log(JSON.stringify(planToJson(plan, { outDir: a, container })));
} else {
  console.log('usage: cli.mjs pack <in> <out> | estimate <in> | plan <out> --container 0x...');
}
