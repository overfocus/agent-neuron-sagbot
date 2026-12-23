// What the neurons share: read the one JSON input, write the one JSON answer, and make outside text safe to print.
import { readFileSync } from 'node:fs';

/** The input the engine sends on stdin. */
export const input = () => JSON.parse(readFileSync(0, 'utf8'));

/** The answer, as one JSON value on stdout. */
export const emit = (value) => console.log(JSON.stringify(value));

/** Stop with a message the engine records as the neuron's failure. */
export const die = (who, message) => { console.error(`${who}: ${message}`); process.exit(1); };

/** One line of plain text: no control characters, no markdown that could break out of a list item or a heading. */
export const plain = (v, max = 120) => String(v ?? '').replace(/[\u0000-\u001f\u007f`*<>[\]|\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** A block of outside text, safe inside a ~~~ fence: no line can close the fence. */
export const block = (v, max = 4000) => String(v ?? '').replace(/\r/g, '').replace(/~{3,}/g, (m) => m.split('').join('\u200b')).slice(0, max);

/** A domain or URL reduced to its host, or null. */
export function hostOf(v) {
  const s = String(v ?? '').trim();
  if (!s) return null;
  try {
    const host = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`).host.toLowerCase();
    return /^[a-z0-9.-]+(:\d+)?$/.test(host) && host.includes('.') ? host : null;
  } catch { return null; }
}
