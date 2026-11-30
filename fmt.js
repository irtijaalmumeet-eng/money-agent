// Formatting helpers — Italian number and date formatting, euro by default.
import { LOCALE } from './config.js';

let currency = 'EUR';
export function setCurrency(c) { currency = c || 'EUR'; }
export function getCurrency() { return currency; }
/** Currencies offered in the selector (ISO 4217). Amounts are shown in the chosen currency; they are not converted. */
export const CURRENCIES = [
  ['EUR', 'Euro'], ['USDT', 'Tether (USDT)'], ['USD', 'US dollar'], ['GBP', 'British pound'], ['CHF', 'Swiss franc'], ['BDT', 'Bangladeshi taka'], ['INR', 'Indian rupee'],
  ['PKR', 'Pakistani rupee'], ['AED', 'UAE dirham'], ['SAR', 'Saudi riyal'], ['QAR', 'Qatari riyal'], ['KWD', 'Kuwaiti dinar'], ['TRY', 'Turkish lira'],
  ['CAD', 'Canadian dollar'], ['AUD', 'Australian dollar'], ['JPY', 'Japanese yen'], ['CNY', 'Chinese yuan'], ['SGD', 'Singapore dollar'], ['MYR', 'Malaysian ringgit'],
  ['NGN', 'Nigerian naira'], ['ZAR', 'South African rand'], ['SEK', 'Swedish krona'], ['NOK', 'Norwegian krone'], ['DKK', 'Danish krone'], ['PLN', 'Polish złoty'], ['RON', 'Romanian leu'],
];
export function currencySymbol(c = currency) {
  try { return (new Intl.NumberFormat('it-IT', { style: 'currency', currency: c, currencyDisplay: 'narrowSymbol' }).formatToParts(0).find((p) => p.type === 'currency') || {}).value || c; } catch (e) { return c; }
}

const nf = new Map();
function numFmt(opts) { opts = { useGrouping: 'always', ...opts }; const k = JSON.stringify(opts); if (!nf.has(k)) nf.set(k, new Intl.NumberFormat(LOCALE, opts)); return nf.get(k); }

export const money = (v, opts = {}) => v == null || isNaN(v) ? '—'
  : (opts.currency || currency) === 'USDT' ? numFmt({ minimumFractionDigits: opts.short ? 0 : 2, maximumFractionDigits: opts.short ? 0 : 2 }).format(v) + ' USDT'
  : numFmt({ style: 'currency', currency: opts.currency || currency, currencyDisplay: 'narrowSymbol', minimumFractionDigits: opts.short ? 0 : 2, maximumFractionDigits: opts.short ? 0 : 2 }).format(v);
export const signedMoney = (v) => v == null ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + money(Math.abs(v));
export const num = (v, d = 2) => v == null || isNaN(v) ? '—' : numFmt({ maximumFractionDigits: d }).format(v);
export const pct = (v, d = 1) => v == null || !isFinite(v) ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + numFmt({ maximumFractionDigits: d, minimumFractionDigits: d }).format(Math.abs(v)) + '%';
export const plainPct = (v, d = 0) => v == null || !isFinite(v) ? '—' : numFmt({ maximumFractionDigits: d }).format(v) + '%';

const df = new Intl.DateTimeFormat(LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric' });
const dfLong = new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const dfShort = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short' });
const tf = new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit' });
const mf = new Intl.DateTimeFormat(LOCALE, { month: 'long', year: 'numeric' });
const mfShort = new Intl.DateTimeFormat(LOCALE, { month: 'short' });
const toDate = (v) => v instanceof Date ? v : (/^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(v + 'T12:00') : /^\d{4}-\d{2}$/.test(v) ? new Date(v + '-01T12:00') : new Date(v));
export const date = (v) => v ? df.format(toDate(v)) : '—';
export const dateLong = (v) => v ? dfLong.format(toDate(v)) : '—';
export const dateShort = (v) => v ? dfShort.format(toDate(v)) : '—';
export const time = (v) => v ? tf.format(toDate(v)) : '';
export const monthName = (ym) => { const s = mf.format(toDate(ym)); return s.charAt(0).toUpperCase() + s.slice(1); };
export const monthShort = (ym) => mfShort.format(toDate(ym));

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const TYPE_LABEL = { income: 'Income', expense: 'Expense', savings_deposit: 'To savings', savings_withdrawal: 'From savings' };
export const ASSET_LABEL = { stock: 'Stock', etf: 'ETF', crypto: 'Crypto', gold: 'Gold', real_estate: 'Real estate', other: 'Other' };
export const SOURCE_LABEL = { manual: 'Manual', ai: 'AI', csv: 'CSV', bank_statement: 'Bank statement', bank_api: 'Bank', recurring: 'Recurring', legacy_import: 'Imported' };
export const PAYMENT_METHODS = ['Card', 'Cash', 'Bank transfer', 'PayPal', 'Direct debit', 'Apple Pay / Google Pay', 'Other'];
