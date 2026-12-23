// Sorts a scan's fixes by who should act on them, in code, with no model:
//
//   technical  a coding agent can make the change: files, headers, markup that says what is already true.
//   words      the change is text a visitor reads (a title, a description, an answer): a person writes or approves it.
//   policy     the change is a decision the site's owner makes (what AI may do with the content, which profiles
//              speak for the site, what is for sale): the owner answers first, then it is technical.
//
//   unsorted   a check these rules do not know (new, or renamed): a person sorts it. It never reaches the agent's
//              prompt by default, since it could be words or policy.
//
// The checks are matched by id where SagBot's docs show one, else by the titles on sagbot.app/methodology.
//
// In:  scan's answer.   Out: { host, siteType, offline?, error?, cost, summary?, technical, words, policy, unsorted, unverified }
import { pathToFileURL } from 'node:url';
import { input, emit, plain } from '../../lib/io.mjs';

export const RULES = [
  { kind: 'technical', test: /^(robots\.txt|xml sitemap|link headers|markdown for agents|api catalog|oauth|mcp server card|a2a agent card|agent skills index|canonical url|https|opengraph tags|hreflang sanity|json-ld structured data|schema matches the page|entity type|entity name consistency|crawlable links|indexable homepage|googlebot allowed|snippets allowed|homepage status code|citable server-rendered text)/i, why: 'a change to files, headers or markup' },
  { kind: 'policy', test: /content.?signal|aipref|bots allowed|web bot auth/i, why: 'what AI crawlers and agents may do with the content is the owner\'s call' },
  { kind: 'policy', test: /sameas|geo-sameas/i, why: 'which profiles speak for the site is the owner\'s call; only real, official ones belong' },
  { kind: 'policy', test: /commerce|x402|payment|mpp/i, why: 'what the site sells to agents, and how it is paid, is the owner\'s call' },
  { kind: 'words', test: /page title|seo-title|meta description|seo-meta-description/i, why: 'a title or description is text people read in search results' },
  { kind: 'words', test: /faq|qapage|answer paragraph|question-style heading|author and date|llms\.txt quality/i, why: 'it changes what the page says' },
  { kind: 'technical', test: /llms\.txt|agent-llms-txt/i, why: 'a file; write its summary from the copy the site already has', note: 'words from existing copy' },
];
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

export function sort(fixes) {
  const out = { technical: [], words: [], policy: [], unsorted: [] };
  for (const f of Array.isArray(fixes) ? fixes : []) {
    if (!f || typeof f.id !== 'string' || !ID.test(f.id)) continue;
    const title = plain(f.title, 80);
    const rule = RULES.find((r) => r.test.test(f.id) || r.test.test(title));
    const item = {
      id: f.id, title, status: f.status === 'partial' ? 'partial' : 'fail',
      fix: typeof f.fix === 'string' ? f.fix : '', // outside text: the report quotes it as data
      why: rule?.why ?? 'a check these rules do not know yet', matched: !!rule,
      ...(rule?.note ? { note: rule.note } : {}),
    };
    out[rule?.kind ?? 'unsorted'].push(item);
  }
  return out;
}

// Run as a neuron (imported by the tests: no stdin read then).
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const a = input();
  const s = a.scan;
  const groups = s ? sort(s.fixes) : { technical: [], words: [], policy: [], unsorted: [] };
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  emit({
    host: a.host, siteType: a.siteType, private: a.private, cost: a.cost ?? 0,
    ...(a.offline ? { offline: true } : {}), ...(a.error ? { error: a.error } : {}),
    ...(s ? {
      summary: {
        scannedAt: typeof s.scanned_at === 'string' ? s.scanned_at : null,
        cached: s.cached === true, complete: s.complete === true,
        ...(s.complete === false && s.fail_reason ? { failReason: plain(s.fail_reason, 200) } : {}),
        agentReady: num(s.scores?.agent_ready), answerReady: num(s.scores?.answer_ready),
        pass: num(s.counts?.pass),
        report: typeof s.report === 'string' && /^https:\/\/sagbot\.app\/[\w./%-]*$/.test(s.report) ? s.report : null,
      },
    } : {}),
    ...groups,
    unverified: (s?.could_not_verify ?? []).filter((x) => x && ID.test(x.id ?? '')).map((x) => ({ id: x.id, title: plain(x.title, 80) })),
  });
}
