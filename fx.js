// Live exchange rates (base EUR), used to convert profiles with different currencies into one.
// Primary: ExchangeRate-API open endpoint (daily market rates, 160+ currencies incl. BDT).
// Fallback: fawazahmed0 currency-api on jsDelivr (daily). Cached in this browser for 1 hour.
const KEY = 'mma-fx-v1';
const MAX_AGE = 10 * 60 * 1000;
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
  const rates = {}; for (const [k, v] of Object.entries(j.eur)) if (/^[a-z]{3,4}$/.test(k) && v > 0) rates[k.toUpperCase()] = v;
  return { rates, updated: new Date(j.date + 'T00:00:00Z').toISOString(), source: 'currency-api (jsDelivr)' };
}

/** Load rates (cached for an hour). Never throws: returns null when offline and nothing is cached. */
export async function loadRates(force = false) {
  const c = cache || readCache();
  if (!force && c && Date.now() - c.fetchedAt < MAX_AGE) { cache = c; return cache; }
  for (const src of [fromErApi, fromJsdelivr]) {
    try { const x = await src(); x.rates.EUR = 1; if (!x.rates.USDT && x.rates.USD) x.rates.USDT = x.rates.USD; cache = { ...x, fetchedAt: Date.now() }; writeCache(cache); return cache; } catch (e) { /* try next */ }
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

// ---------- Rates of a given day (frozen into each entry) ----------
// Every transaction keeps its value in these currencies at the rate of its own day,
// so totals in them never move when the market moves later.
import { CURRENCIES } from './fmt.js';
export const FROZEN = CURRENCIES.map(([c]) => c);
const dayMem = new Map();
async function fetchDay(day) {
  const urls = [`https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${day}/v1/currencies/eur.json`, `https://${day}.currency-api.pages.dev/v1/currencies/eur.json`];
  for (const u of urls) {
    try { const r = await withTimeout(fetch(u), 8000); if (!r.ok) continue; const j = await r.json(); if (!j.eur) continue;
      const rates = { EUR: 1 }; for (const [k, v] of Object.entries(j.eur)) if (v > 0) rates[k.toUpperCase()] = v;
      if (!rates.USDT && rates.USD) rates.USDT = rates.USD; return rates; } catch (e) { /* next */ }
  }
  return null;
}
/** EUR-based rates for a YYYY-MM-DD day. Today/future or unpublished days use the latest rates. */
export async function ratesOn(day) {
  const todayStr = new Date().toISOString().slice(0, 10);
  if (day > todayStr) day = todayStr;
  if (dayMem.has(day)) return dayMem.get(day);
  const lsKey = 'mma-fxd2-' + day;
  try { const c = JSON.parse(localStorage.getItem(lsKey) || 'null'); if (c) { dayMem.set(day, c); return c; } } catch (e) {}
  const p = (async () => {
    let r = day < todayStr ? await fetchDay(day) : null;
    const past = !!r;
    if (!r) { const l = await loadRates(); r = l ? { ...l.rates } : null; if (r && !r.USDT && r.USD) r.USDT = r.USD; }
    if (r && past) { const slim = {}; for (const c of FROZEN) if (r[c]) slim[c] = r[c]; try { localStorage.setItem(lsKey, JSON.stringify(slim)); } catch (e) {} }
    return r;
  })();
  dayMem.set(day, p); const r = await p; if (!r) dayMem.delete(day); else dayMem.set(day, r); return r;
}
/** The rates of `day` (EUR-based, every currency in the list), saved inside the entry forever. null if unknown. */
export async function snapshot(amount, from, day) {
  const r = await ratesOn(day); if (!r || !r[from]) return null;
  const rates = {}; for (const c of FROZEN) if (r[c] > 0) rates[c] = r[c];
  rates[from] = r[from];
  return { d: day, r: rates };
}
/** Convert with the rates saved in an entry. null if that currency wasn't saved. */
export function frozenRate(fx, from, to) {
  if (from === to) return 1;
  const r = fx && fx.r; if (!r || !(r[from] > 0) || !(r[to] > 0)) return null;
  return r[to] / r[from];
}
