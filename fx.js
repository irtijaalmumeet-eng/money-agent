// Live exchange rates (base EUR), used to convert profiles with different currencies into one.
// Primary: ExchangeRate-API open endpoint (daily market rates, 160+ currencies incl. BDT).
// Fallback: fawazahmed0 currency-api on jsDelivr (daily). Cached in this browser for 1 hour.
const KEY = 'mma-fx-v1';
const MAX_AGE = 60 * 60 * 1000;
let cache = null; // { rates: {EUR:1, USD:..}, updated: ISO, source: string, fetchedAt: ms }

function readCache() { try { const c = JSON.parse(localStorage.getItem(KEY) || 'null'); if (c && c.rates) return c; } catch (e) {} return null; }
function writeCache(c) { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch (e) {} }
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

async function fromErApi() {
  const r = await withTimeout(fetch('https://open.er-api.com/v6/latest/EUR'), 6000);
  const j = await r.json();
  if (j.result !== 'success' || !j.rates) throw new Error('rates unavailable');
  return { rates: j.rates, updated: j.time_last_update_utc ? new Date(j.time_last_update_utc).toISOString() : new Date().toISOString(), source: 'ExchangeRate-API' };
}
async function fromJsdelivr() {
  const r = await withTimeout(fetch('https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/eur.json'), 6000);
  const j = await r.json(); if (!j.eur) throw new Error('rates unavailable');
  const rates = {}; for (const [k, v] of Object.entries(j.eur)) if (/^[a-z]{3}$/.test(k) && v > 0) rates[k.toUpperCase()] = v;
  return { rates, updated: new Date(j.date + 'T00:00:00Z').toISOString(), source: 'currency-api (jsDelivr)' };
}

/** Load rates (cached for an hour). Never throws: returns null when offline and nothing is cached. */
export async function loadRates(force = false) {
  const c = cache || readCache();
  if (!force && c && Date.now() - c.fetchedAt < MAX_AGE) { cache = c; return cache; }
  for (const src of [fromErApi, fromJsdelivr]) {
    try { const x = await src(); x.rates.EUR = 1; cache = { ...x, fetchedAt: Date.now() }; writeCache(cache); return cache; } catch (e) { /* try next */ }
  }
  cache = c || null; // fall back to an older copy if we have one
  return cache;
}
/** Multiplier to turn an amount in `from` into `to`, or null if unknown. */
export function rate(from, to) {
  if (!from || !to || from === to) return 1;
  if (!cache) return null;
  const a = cache.rates[from], b = cache.rates[to];
  return a > 0 && b > 0 ? b / a : null;
}
export const ratesInfo = () => cache;
