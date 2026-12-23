#!/usr/bin/env node
// Runs sagbot.network.json on the engine, one request per domain named.
//
//   node bin/run.mjs example.com other.example        scan each (needs SAGBOT_TOKEN)
//   node bin/run.mjs --type app --private example.com  site type and a private scan, for every domain named
//   node bin/run.mjs --offline example.com             answer from fixtures/example.com.scan.json, no API call
//   node bin/run.mjs --check                           check the network file
//
// The engine is NEURON_ENGINE, else neuron-engine on PATH.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const network = join(root, 'sagbot.network.json');
const engine = process.env.NEURON_ENGINE
  || (process.env.PATH ?? '').split(delimiter).map((d) => join(d, 'neuron-engine')).find((p) => existsSync(p));
if (!engine || !existsSync(engine)) {
  console.error('No neuron-engine found. Install it (README, step 2):\n  cargo install --git https://github.com/overfocus/agent-neuron --tag v0.20.1 --locked agent-neuron-engine-rs');
  process.exit(2);
}

const args = process.argv.slice(2);
if (args.includes('--check')) process.exit(spawnSync(engine, ['check', network], { stdio: 'inherit' }).status ?? 1);

const opts = {};
const domains = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--type') opts.siteType = args[++i];
  else if (a === '--private') opts.private = true;
  else if (a === '--max-age') opts.maxAgeHours = Number(args[++i]);
  else if (a === '--offline') opts.offline = true;
  else if (a.startsWith('-')) { console.error(`unknown option ${a}`); process.exit(2); }
  else domains.push(a);
}
if (!domains.length) { console.error('usage: npm run scan -- <domain> [<domain> ...] [--type content|app|shop] [--private] [--max-age <hours>] [--offline]'); process.exit(2); }

const env = { ...process.env };
if (opts.offline) env.SAGBOT_FIXTURE = join(root, 'fixtures/example.com.scan.json');
const { offline, ...payload } = opts;
const tmp = mkdtempSync(join(tmpdir(), 'sagbot-'));
const inputs = join(tmp, 'inputs.jsonl'), result = join(tmp, 'result.json');
writeFileSync(inputs, domains.map((domain) => JSON.stringify({ at: 0, source: 'request', payload: { domain, ...payload } })).join('\n') + '\n');
const r = spawnSync(engine, ['run', network, '--inputs', inputs, '--result', result], { env, encoding: 'utf8' });
if (r.status !== 0 && !existsSync(result)) { process.stderr.write(r.stderr || r.stdout); rmSync(tmp, { recursive: true, force: true }); process.exit(r.status ?? 1); }

const run = JSON.parse(readFileSync(result, 'utf8'));
rmSync(tmp, { recursive: true, force: true });
for (const t of run.traces ?? []) for (const f of t.failures ?? []) console.log(`failed: ${JSON.stringify(f).slice(0, 400)}`);
for (const a of (run.traces ?? []).flatMap((t) => t.answers ?? []).map((x) => x.payload ?? x)) {
  if (a.error) { console.log(`${a.host}: not scanned: ${a.error}`); continue; }
  console.log(`${a.host}: agent ready ${a.agentReady ?? '-'}, answer ready ${a.answerReady ?? '-'}; ${a.technical} technical, ${a.words} words, ${a.policy} policy, ${a.unsorted} unsorted${a.cost ? `; $${a.cost}` : ''}`);
  console.log(`  report: ${a.file}`);
}
process.exit(r.status ?? 0);
