// Scans one site with SagBot's Scan API (https://sagbot.app/docs/scan-api).
//
// Reads the stored scan first (free, and not counted against the 3-a-minute limit) and uses it when it is complete
// and younger than maxAgeHours; otherwise runs one scan. (The stored scan is the newest, complete or not: one made
// while the site was down is not reused.) A POST has no idempotency key, so after a timeout it reads the stored scan
// once more instead of posting again, and takes it when it is a new one. Any API error is part of the answer, never a
// crash, so one bad site does not stop a run over many.
//
// Offline: SAGBOT_FIXTURE=<file> answers from a recorded scan and calls nothing (npm run demo, the tests).
//
// In:  { domain, siteType?: "content" | "app" | "shop", private?: boolean, maxAgeHours?: number (default 24) }
// Out: { host, scan?, error?, cost }
import { readFileSync } from 'node:fs';
import { input, emit, die, hostOf } from '../../lib/io.mjs';

const req = input();
const host = hostOf(req?.domain);
if (!host) die('scan', 'domain must be a domain or a URL');
const siteType = ['content', 'app', 'shop'].includes(req.siteType) ? req.siteType : 'content';
const priv = req.private === true;
const maxAgeMs = (Number.isFinite(req.maxAgeHours) ? req.maxAgeHours : 24) * 3600_000;
const answer = (o) => { emit({ host, siteType, private: priv, cost: 0, ...o }); process.exit(0); };

if (process.env.SAGBOT_FIXTURE) answer({ scan: JSON.parse(readFileSync(process.env.SAGBOT_FIXTURE, 'utf8')), offline: true });

const token = process.env.SAGBOT_TOKEN;
if (!token) answer({ error: 'no SAGBOT_TOKEN: make one at sagbot.app/account/credentials, or run `npm run demo` offline' });
const api = (process.env.SAGBOT_API ?? 'https://api.sagbot.app').replace(/\/+$/, '');
const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json', 'User-Agent': 'agent-neuron-sagbot/0.1' };

async function call(method, path, body, ms) {
  const r = await fetch(`${api}${path}`, {
    method,
    headers: body ? { ...headers, 'Content-Type': 'application/json' } : headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(ms),
  });
  return { status: r.status, json: await r.json().catch(() => null), cost: Number(r.headers.get('x-cost-usd') ?? NaN) };
}
const why = (r) => `${r.status} ${r.json?.error?.code ?? 'error'}${r.json?.error?.request_id ? ` (request ${String(r.json.error.request_id).slice(0, 40)})` : ''}`;
const latest = () => call('GET', `/v1/scans/latest?${new URLSearchParams({ domain: host, site_type: siteType, private: String(priv) })}`, null, 30_000);
const reusable = (r) => r.status === 200 && r.json?.complete === true && Date.now() - Date.parse(r.json.scanned_at ?? '') < maxAgeMs;
const newer = (r, than) => r.status === 200 && Date.parse(r.json?.scanned_at ?? '') > (Date.parse(than.json?.scanned_at ?? '') || 0);

try {
  const stored = await latest();
  if (reusable(stored)) answer({ scan: stored.json });
  if (![200, 404].includes(stored.status)) answer({ error: `reading the stored scan: ${why(stored)}` });
  let scanned;
  try {
    // The docs ask for a timeout of at least 90 s; a scan takes about 20. (The tests shorten it.)
    scanned = await call('POST', '/v1/scan', { domain: host, site_type: siteType, rescan: false, private: priv }, Number(process.env.SAGBOT_SCAN_TIMEOUT_MS) || 90_000);
  } catch (e) {
    if (e?.name !== 'TimeoutError') throw e;
    const again = await latest();
    // Newer than the one before the POST, it is this scan: complete or not, it is the site as it is now.
    if (newer(again, stored)) answer({ scan: again.json });
    answer({ error: 'the scan timed out and no new scan is stored yet' });
  }
  if (scanned.status !== 200) answer({ error: `scanning: ${why(scanned)}` });
  answer({ scan: scanned.json, cost: Number.isFinite(scanned.cost) ? scanned.cost : (scanned.json?.cost_usd ?? 0) });
} catch (e) {
  answer({ error: `${e?.name ?? 'Error'}: ${String(e?.message ?? e).slice(0, 200)}` });
}
