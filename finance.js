// Pure finance calculations. No DOM, no network — every number on the dashboard comes from here.
// All money maths is done in integer cents to avoid floating-point drift.

export const toCents = (v) => Math.round(Number(v || 0) * 100);
export const fromCents = (c) => c / 100;

const pad = (n) => String(n).padStart(2, '0');
/** Local calendar date key YYYY-MM-DD for a Date or ISO timestamp. */
export function dayKey(d) {
  const x = d instanceof Date ? d : new Date(d);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}
export const monthKey = (d) => dayKey(d).slice(0, 7);
export function parseDay(key) { const [y, m, dd] = key.split('-').map(Number); return new Date(y, m - 1, dd || 1); }
export function addDays(key, n) { const d = parseDay(key); d.setDate(d.getDate() + n); return dayKey(d); }

export function monthRange(year, month /* 1-12 */) {
  const last = new Date(year, month, 0).getDate();
  return { from: `${year}-${pad(month)}-01`, to: `${year}-${pad(month)}-${pad(last)}` };
}
export function prevMonth(year, month) { return month === 1 ? [year - 1, 12] : [year, month - 1]; }
/** Monday-to-Sunday week containing `key`. */
export function weekRange(key) {
  const d = parseDay(key); const dow = (d.getDay() + 6) % 7;
  const from = addDays(key, -dow); return { from, to: addDays(from, 6) };
}
export function yearRange(year) { return { from: `${year}-01-01`, to: `${year}-12-31` }; }
export function daysBetween(from, to) {
  return Math.round((parseDay(to) - parseDay(from)) / 86400000) + 1;
}
export function eachDay(from, to) { const out = []; for (let k = from; k <= to; k = addDays(k, 1)) out.push(k); return out; }

export const inRange = (t, from, to) => { const k = dayKey(t.occurred_at); return k >= from && k <= to; };

/** Percent change, or null when the previous value is 0 (no meaningful %). */
export function pctChange(curr, prev) {
  if (prev === 0 || prev == null || curr == null) return null;
  return ((curr - prev) / Math.abs(prev)) * 100;
}

/**
 * Exact summary of a date range.
 * @param txs  transactions [{occurred_at, amount, type, category_id, income_source_id, ...}]
 * @param cats Map id -> {name, kind}
 * @param today optional YYYY-MM-DD to limit "average per day" to days elapsed
 */
export function summarize(txs, cats, from, to, today = dayKey(new Date())) {
  let inc = 0, exp = 0, dep = 0, wd = 0, n = 0;
  const byCat = new Map(), byIncCat = new Map(), bySource = new Map(), byDay = new Map(), byPay = new Map();
  for (const t of txs) {
    if (!inRange(t, from, to)) continue;
    const c = toCents(t.amount); const k = dayKey(t.occurred_at); n++;
    const day = byDay.get(k) || { income: 0, expense: 0 };
    const catName = (cats.get(t.category_id) || {}).name || (t.type === 'income' ? 'Uncategorised income' : 'Uncategorised');
    if (t.type === 'income') {
      inc += c; day.income += c; byIncCat.set(catName, (byIncCat.get(catName) || 0) + c);
      const src = t.income_source_name || null; if (src) bySource.set(src, (bySource.get(src) || 0) + c);
    } else if (t.type === 'expense') {
      exp += c; day.expense += c; byCat.set(catName, (byCat.get(catName) || 0) + c);
      const pm = t.payment_method || 'Not specified'; byPay.set(pm, (byPay.get(pm) || 0) + c);
    } else if (t.type === 'savings_deposit') dep += c;
    else if (t.type === 'savings_withdrawal') wd += c;
    byDay.set(k, day);
  }
  const lastCounted = to < today ? to : (from > today ? from : today);
  const days = Math.max(1, daysBetween(from, lastCounted));
  let best = null, worst = null;
  for (const [k, v] of byDay) {
    if (v.income > 0 && (!best || v.income > best.cents)) best = { date: k, cents: v.income };
    if (v.expense > 0 && (!worst || v.expense > worst.cents)) worst = { date: k, cents: v.expense };
  }
  const sortDesc = (m) => [...m].sort((a, b) => b[1] - a[1]).map(([name, cents]) => ({ name, amount: fromCents(cents) }));
  return {
    from, to, count: n, daysCounted: days,
    income: fromCents(inc), expenses: fromCents(exp), net: fromCents(inc - exp),
    savingsDeposits: fromCents(dep), savingsWithdrawals: fromCents(wd), netSaved: fromCents(dep - wd),
    savingsRate: inc ? ((inc - exp) / inc) * 100 : null,
    avgDailyIncome: fromCents(Math.round(inc / days)), avgDailyExpense: fromCents(Math.round(exp / days)),
    bestEarningDay: best && { date: best.date, amount: fromCents(best.cents) },
    mostExpensiveDay: worst && { date: worst.date, amount: fromCents(worst.cents) },
    expenseByCategory: sortDesc(byCat), incomeByCategory: sortDesc(byIncCat), incomeBySource: sortDesc(bySource),
    expenseByPaymentMethod: sortDesc(byPay),
    byDay: [...byDay].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([date, v]) => ({ date, income: fromCents(v.income), expense: fromCents(v.expense) })),
  };
}

/** Income/expense grouped by Monday-start week inside a range. */
export function byWeek(txs, from, to) {
  const m = new Map();
  for (const t of txs) {
    if (!inRange(t, from, to) || (t.type !== 'income' && t.type !== 'expense')) continue;
    const w = weekRange(dayKey(t.occurred_at)).from;
    const v = m.get(w) || { income: 0, expense: 0 }; v[t.type] += toCents(t.amount); m.set(w, v);
  }
  return [...m].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([week, v]) => ({ week, income: fromCents(v.income), expense: fromCents(v.expense) }));
}

/** Income/expense per calendar month for the last `n` months ending at (year, month). */
export function monthlySeries(txs, year, month, n = 12) {
  const out = []; let y = year, mo = month;
  for (let i = 0; i < n; i++) { out.unshift({ y, mo }); [y, mo] = prevMonth(y, mo); }
  const idx = new Map(out.map((x, i) => [`${x.y}-${pad(x.mo)}`, i]));
  const sums = out.map(() => ({ income: 0, expense: 0, dep: 0, wd: 0 }));
  for (const t of txs) {
    const i = idx.get(monthKey(t.occurred_at)); if (i == null) continue;
    const c = toCents(t.amount);
    if (t.type === 'income') sums[i].income += c; else if (t.type === 'expense') sums[i].expense += c;
    else if (t.type === 'savings_deposit') sums[i].dep += c; else if (t.type === 'savings_withdrawal') sums[i].wd += c;
  }
  return out.map((x, i) => ({
    month: `${x.y}-${pad(x.mo)}`, income: fromCents(sums[i].income), expense: fromCents(sums[i].expense),
    net: fromCents(sums[i].income - sums[i].expense), saved: fromCents(sums[i].dep - sums[i].wd),
  }));
}

// ---------------- Investments ----------------
/**
 * Per-investment figures. Cash in = buys/deposits incl. fees; cash out = sells/withdrawals net of fees.
 * Profit/loss = current value + cash returned − cash put in (includes realised gains from sales).
 * Invested capital (net) = cash in − cash out. ROI = P/L ÷ cash in × 100.
 * asOf (YYYY-MM-DD) limits to transactions and prices on or before that day.
 */
export function investmentStats(inv, invTxs, prices = [], asOf = null) {
  let qty = 0, cashIn = 0, cashOut = 0, fees = 0, unitsBought = 0;
  const hist = [];
  for (const t of invTxs) {
    if (t.investment_id !== inv.id) continue;
    if (asOf && dayKey(t.occurred_at) > asOf) continue;
    const amt = toCents(t.amount), fee = toCents(t.fees); fees += fee;
    if (t.kind === 'buy' || t.kind === 'deposit') { cashIn += amt + fee; if (t.kind === 'buy') { qty += Number(t.quantity || 0); unitsBought += Number(t.quantity || 0); } }
    else { cashOut += amt - fee; if (t.kind === 'sell') qty -= Number(t.quantity || 0); }
    hist.push(t);
  }
  qty = Math.round(qty * 1e8) / 1e8;
  let price = inv.current_price != null ? Number(inv.current_price) : null;
  let valueManual = inv.current_value != null ? toCents(inv.current_value) : null;
  let priceDate = inv.price_updated_at || null, source = inv.price_source || 'manual';
  if (asOf) { // historical valuation from recorded price history
    const p = prices.filter((x) => x.investment_id === inv.id && dayKey(x.recorded_at) <= asOf)
      .sort((a, b) => (a.recorded_at < b.recorded_at ? -1 : 1)).pop();
    price = p && p.price != null ? Number(p.price) : null; valueManual = p && p.value != null ? toCents(p.value) : null;
    priceDate = p ? p.recorded_at : null; source = p ? p.source : null;
  }
  let value = null;
  if (inv.tracking === 'value') value = valueManual;
  else if (qty <= 0) value = 0;
  else if (price != null) value = Math.round(qty * price * 100);
  const pl = value == null ? null : value + cashOut - cashIn;
  return {
    id: inv.id, name: inv.name, asset_type: inv.asset_type, tracking: inv.tracking, symbol: inv.symbol || null,
    quantity: inv.tracking === 'units' ? qty : null,
    avgBuyPrice: unitsBought ? fromCents(Math.round(cashIn / unitsBought)) : null,
    currentPrice: inv.tracking === 'units' ? price : null,
    priceSource: source, priceUpdatedAt: priceDate,
    cashIn: fromCents(cashIn), cashOut: fromCents(cashOut), fees: fromCents(fees),
    investedCapital: fromCents(cashIn - cashOut),
    currentValue: value == null ? null : fromCents(value),
    profitLoss: pl == null ? null : fromCents(pl),
    returnPct: pl == null || !cashIn ? null : (pl / cashIn) * 100,
    missingPrice: value == null,
    transactions: hist.length,
  };
}

export function portfolio(invs, invTxs, prices = [], asOf = null) {
  const rows = invs.filter((i) => !i.archived).map((i) => investmentStats(i, invTxs, prices, asOf));
  let cin = 0, cout = 0, val = 0, plc = 0, cinPriced = 0; let missing = 0;
  for (const r of rows) {
    cin += toCents(r.cashIn); cout += toCents(r.cashOut);
    if (r.missingPrice) { missing++; continue; }
    val += toCents(r.currentValue); plc += toCents(r.profitLoss); cinPriced += toCents(r.cashIn);
  }
  return {
    rows, count: rows.length, missingPrices: missing,
    totalInvested: fromCents(cin - cout), totalCashIn: fromCents(cin), totalCashOut: fromCents(cout),
    currentValue: fromCents(val), profitLoss: fromCents(plc),
    roiPct: cinPriced ? (plc / cinPriced) * 100 : null,
  };
}

// ---------------- Balances ----------------
/** Available balance and total savings, optionally as of the end of a given day. */
export function balances(profile, txs, invTxs, asOf = null) {
  let bal = toCents(profile?.opening_balance), sav = toCents(profile?.opening_savings);
  for (const t of txs) {
    if (asOf && dayKey(t.occurred_at) > asOf) continue;
    const c = toCents(t.amount);
    if (t.type === 'income') bal += c;
    else if (t.type === 'expense') bal -= c;
    else if (t.type === 'savings_deposit') { bal -= c; sav += c; }
    else if (t.type === 'savings_withdrawal') { bal += c; sav -= c; }
  }
  for (const t of invTxs) {
    if (asOf && dayKey(t.occurred_at) > asOf) continue;
    if (t.affects_balance === false) continue;
    const amt = toCents(t.amount), fee = toCents(t.fees);
    if (t.kind === 'buy' || t.kind === 'deposit') bal -= amt + fee; else bal += amt - fee;
  }
  return { available: fromCents(bal), savings: fromCents(sav) };
}

// ---------------- Budgets ----------------
/** Pick the budget rows for a month: month-specific rows override the default (month = null) rows. */
export function budgetsForMonth(budgets, ym) {
  const m = `${ym}-01`; const out = new Map();
  for (const b of budgets) if (b.month == null) out.set(b.kind + ':' + (b.category_id || ''), b);
  for (const b of budgets) if (b.month && String(b.month).slice(0, 10) === m) out.set(b.kind + ':' + (b.category_id || ''), b);
  return [...out.values()];
}

export function budgetProgress(budgets, cats, txs, invTxs, ym, today = dayKey(new Date())) {
  const [y, mo] = ym.split('-').map(Number); const { from, to } = monthRange(y, mo);
  const s = summarize(txs, cats, from, to, today);
  const spentByCatId = new Map();
  for (const t of txs) if (t.type === 'expense' && inRange(t, from, to)) spentByCatId.set(t.category_id, (spentByCatId.get(t.category_id) || 0) + toCents(t.amount));
  let invContrib = 0;
  for (const t of invTxs) if ((t.kind === 'buy' || t.kind === 'deposit') && dayKey(t.occurred_at) >= from && dayKey(t.occurred_at) <= to) invContrib += toCents(t.amount) + toCents(t.fees);
  const actual = {
    spending_limit: toCents(s.expenses), income_target: toCents(s.income),
    savings_target: toCents(s.savingsDeposits) - toCents(s.savingsWithdrawals), investment_target: invContrib,
  };
  return budgetsForMonth(budgets, ym).map((b) => {
    const target = toCents(b.amount);
    const act = b.kind === 'category' ? (spentByCatId.get(b.category_id) || 0) : actual[b.kind];
    const isLimit = b.kind === 'category' || b.kind === 'spending_limit';
    const ratio = target ? act / target : null;
    let status = 'ok';
    if (isLimit) status = ratio == null ? 'ok' : ratio > 1 ? 'over' : ratio >= 0.8 ? 'warning' : 'ok';
    else status = ratio != null && ratio >= 1 ? 'reached' : 'in_progress';
    return {
      id: b.id, kind: b.kind, category_id: b.category_id || null,
      label: b.kind === 'category' ? ((cats.get(b.category_id) || {}).name || 'Category') : b.kind,
      target: fromCents(target), actual: fromCents(act),
      remaining: fromCents(target - act), pct: ratio == null ? null : ratio * 100, status,
      isMonthSpecific: !!b.month,
    };
  });
}

// ---------------- Safe calculator for the AI ----------------
export function calculate(expr) {
  const s = String(expr).replace(/\s+/g, '').replace(/,/g, '.');
  if (!/^[0-9+\-*/().%]+$/.test(s) || s.length > 300) throw new Error('Only numbers and + - * / ( ) are allowed');
  let i = 0;
  const peek = () => s[i];
  function num() {
    const m = /^\d*\.?\d+(?:e[+-]?\d+)?/i.exec(s.slice(i)); if (!m) throw new Error('Expected a number at ' + i);
    i += m[0].length; return parseFloat(m[0]);
  }
  function factor() {
    if (peek() === '-') { i++; return -factor(); }
    if (peek() === '+') { i++; return factor(); }
    let v;
    if (peek() === '(') { i++; v = expr_(); if (s[i++] !== ')') throw new Error('Missing )'); }
    else v = num();
    if (peek() === '%') { i++; v = v / 100; }
    return v;
  }
  function term() { let v = factor(); while (peek() === '*' || peek() === '/') { const o = s[i++]; const r = factor(); if (o === '/' && r === 0) throw new Error('Division by zero'); v = o === '*' ? v * r : v / r; } return v; }
  function expr_() { let v = term(); while (peek() === '+' || peek() === '-') { const o = s[i++]; const r = term(); v = o === '+' ? v + r : v - r; } return v; }
  const v = expr_(); if (i !== s.length) throw new Error('Unexpected character at ' + i);
  return Math.round(v * 1e8) / 1e8;
}

// ---------------- CSV ----------------
export function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/, 1)[0] || '';
  const delim = [';', ',', '\t'].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
    else if (ch === '"') q = true;
    else if (ch === delim) { row.push(f); f = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(f); f = ''; if (row.some((x) => x.trim() !== '')) rows.push(row); row = []; }
    else f += ch;
  }
  row.push(f); if (row.some((x) => x.trim() !== '')) rows.push(row);
  return { delimiter: delim, header: rows[0] || [], rows: rows.slice(1) };
}

/** Parse amounts like "1.234,56", "-35,00 €", "1,234.56", "(12.50)". Returns number or null. */
export function parseAmount(raw) {
  if (raw == null) return null;
  let s = String(raw).trim(); if (!s) return null;
  let neg = /^\(.*\)$/.test(s) || /-/.test(s.replace(/e-\d/i, ''));
  s = s.replace(/[^\d.,]/g, '');
  if (!s) return null;
  // A single separator followed by exactly 3 digits is a thousands separator: 5.300 = 5300, 1,500 = 1500
  if (/^\d{1,3}[.,]\d{3}$/.test(s)) { const v = parseFloat(s.replace(/[.,]/, '')); return neg ? -v : v; }
  const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
  if (lc > ld) s = s.replace(/\./g, '').replace(',', '.');           // 1.234,56
  else if (ld > lc) s = s.replace(/,/g, '');                           // 1,234.56
  const v = parseFloat(s); if (!isFinite(v)) return null;
  return neg ? -v : v;
}

/** Parse dates: 2026-11-29, 29/11/2026, 29.11.2026, 29-11-26, with optional time. Day-first for slashes. */
export function parseDate(raw) {
  const s = String(raw || '').trim(); let m;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/.exec(s))) return mk(+m[1], +m[2], +m[3], m[4], m[5]);
  if ((m = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})(?:\s+(\d{1,2}):(\d{2}))?/.exec(s))) {
    let y = +m[3]; if (y < 100) y += 2000; return mk(y, +m[2], +m[1], m[4], m[5]);
  }
  return null;
  function mk(y, mo, d, hh, mm) {
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    const dt = new Date(y, mo - 1, d, hh ? +hh : 12, mm ? +mm : 0);
    if (dt.getMonth() !== mo - 1) return null; return dt;
  }
}
