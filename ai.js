// AI assistant: Claude runs on the server (Supabase Edge Function); every number it uses
// comes from these tools, which compute exact figures from the user's own database rows.
import { sb, state, findCategory, V, findWs, wsName, writeWs, partnerName } from './store.js';
import { AI_FUNCTION } from './config.js';
import * as F from './finance.js';
import { getCurrency } from './fmt.js';

const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
function needRange(i) { if (!isDay(i.from) || !isDay(i.to)) throw new Error('from and to must be YYYY-MM-DD'); if (i.from > i.to) throw new Error('from is after to'); }
const r2 = (v) => v == null ? null : Math.round(v * 100) / 100;
/** Data for the profile the AI asked about (default: the one selected in the app). */
function D(i = {}) {
  const ws = i.profile ? findWs(i.profile) : state.ws;
  if (!ws) throw new Error('No profile named "' + i.profile + '". Profiles: ' + state.workspaces.map((w) => w.name).join(', '));
  const d = V(ws); return { ...d, label: ws === 'all' ? 'All profiles combined' : wsName(ws) };
}

function summary(from, to, d) {
  const s = F.summarize(d.txs, state.catMap, from, to);
  return {
    profile: d.label, currency: d.currency, converted_at_live_rates: d.converted || undefined, period: { from, to }, transactions: s.count,
    income: s.income, expenses: s.expenses, net_profit: s.net,
    savings_deposits: s.savingsDeposits, savings_withdrawals: s.savingsWithdrawals,
    savings_rate_pct: r2(s.savingsRate), days_counted_for_averages: s.daysCounted,
    average_daily_income: s.avgDailyIncome, average_daily_expense: s.avgDailyExpense,
    best_earning_day: s.bestEarningDay, most_expensive_day: s.mostExpensiveDay,
    expense_by_category: s.expenseByCategory, income_by_category: s.incomeByCategory, income_by_source: s.incomeBySource,
    expense_by_payment_method: s.expenseByPaymentMethod,
    expense_by_partner: (() => { const m = new Map(); for (const t of d.txs) if (t.type === 'expense' && F.inRange(t, from, to)) { const k = partnerName(t.partner_id) || 'Not on a partner'; m.set(k, (m.get(k) || 0) + F.toCents(t.amount)); } return [...m].map(([name, c]) => ({ name, amount: F.fromCents(c) })); })(),
    totals_per_day: s.byDay.length > 62 ? 'omitted (range too long); ask for a shorter range' : s.byDay,
    note: s.count === 0 ? 'No transactions recorded in this period.' : undefined,
  };
}

export const TOOL_IMPL = {
  financial_summary(i) { needRange(i); return summary(i.from, i.to, D(i)); },
  compare_periods(i) {
    needRange(i.current); needRange(i.previous); const d = D(i);
    const a = F.summarize(d.txs, state.catMap, i.current.from, i.current.to), b = F.summarize(d.txs, state.catMap, i.previous.from, i.previous.to);
    const diff = (x, y) => ({ current: x, previous: y, difference: r2(x - y), change_pct: r2(F.pctChange(x, y)) });
    return { profile: d.label, currency: d.currency, current: i.current, previous: i.previous, income: diff(a.income, b.income), expenses: diff(a.expenses, b.expenses), net_profit: diff(a.net, b.net), transactions: { current: a.count, previous: b.count } };
  },
  query_transactions(i) {
    const d = D(i); let rows = d.txs.slice();
    if (i.from) rows = rows.filter((t) => F.dayKey(t.occurred_at) >= i.from);
    if (i.to) rows = rows.filter((t) => F.dayKey(t.occurred_at) <= i.to);
    if (i.type) rows = rows.filter((t) => t.type === i.type);
    if (i.category) { const n = i.category.toLowerCase(); rows = rows.filter((t) => ((state.catMap.get(t.category_id) || {}).name || '').toLowerCase().includes(n)); }
    if (i.search) { const n = i.search.toLowerCase(); rows = rows.filter((t) => (t.description + ' ' + (t.notes || '')).toLowerCase().includes(n)); }
    if (i.sort === 'oldest') rows.sort((a, b) => (a.occurred_at < b.occurred_at ? -1 : 1));
    else if (i.sort === 'largest') rows.sort((a, b) => b.amount - a.amount);
    const total = rows.reduce((s, t) => s + F.toCents(t.amount), 0);
    const limit = Math.min(200, Math.max(1, i.limit || 50));
    return {
      profile: d.label, currency: d.currency, matching: rows.length, total_amount: F.fromCents(total),
      rows: rows.slice(0, limit).map((t) => ({ profile: wsName(t.workspace_id), partner: partnerName(t.partner_id) || null, date: F.dayKey(t.occurred_at), time: new Date(t.occurred_at).toTimeString().slice(0, 5), description: t.description, amount: Number(t.amount), type: t.type, category: (state.catMap.get(t.category_id) || {}).name || null, payment_method: t.payment_method, notes: t.notes })),
      truncated: rows.length > limit,
    };
  },
  get_balances(i) {
    const d = D(i); const b = F.balances(d.opening, d.txs, d.invTxs), p = F.portfolio(d.invs, d.invTxs, d.prices);
    return {
      profile: d.label, currency: d.currency,
      available_balance: b.available, total_savings: b.savings,
      opening_balance_included: d.opening.opening_balance, opening_savings_included: d.opening.opening_savings,
      investments: { count: p.count, invested_capital_net: p.totalInvested, current_value: p.currentValue, profit_loss: p.profitLoss, roi_pct: r2(p.roiPct), investments_missing_current_price: p.missingPrices },
      note: 'Available balance = opening balance + income − expenses − money moved to savings + money taken from savings − investment purchases + investment sale proceeds.',
    };
  },
  get_investments(i) {
    const d = D(i); const p = F.portfolio(d.invs, d.invTxs, d.prices);
    return { profile: d.label, currency: d.currency, totals: { invested_capital_net: p.totalInvested, cash_put_in: p.totalCashIn, cash_taken_out: p.totalCashOut, current_value: p.currentValue, profit_loss: p.profitLoss, roi_pct: r2(p.roiPct), missing_prices: p.missingPrices },
      investments: p.rows.map((r) => ({ ...r, returnPct: r2(r.returnPct), price_note: r.missingPrice ? 'No current price/value entered yet' : `${r.priceSource === 'api' ? 'From market data API' : 'Manually updated'}${r.priceUpdatedAt ? ' on ' + F.dayKey(r.priceUpdatedAt) : ''}` })),
      note: p.count === 0 ? 'No investments recorded.' : undefined };
  },
  get_budgets(i) {
    if (!/^\d{4}-\d{2}$/.test(i.month || '')) throw new Error('month must be YYYY-MM');
    const d = D(i); if (d.ws === 'all') return { note: 'Budgets are set per profile. Ask about one profile, e.g. Personal or a business.', profiles: state.workspaces.map((w) => w.name) };
    const rows = F.budgetProgress(d.budgets, state.catMap, d.txs, d.invTxs, i.month);
    return { profile: d.label, currency: d.currency, month: i.month, budgets: rows.map((r) => ({ ...r, pct: r2(r.pct) })), note: rows.length ? undefined : 'No budgets or targets set for this month.' };
  },
  calculate(i) { return { expression: i.expression, result: F.calculate(i.expression) }; },
};

/** Turn the AI's proposal into form-ready drafts. Nothing is saved here. */
export function draftsFromProposal(input) {
  return (input.transactions || []).slice(0, 20).map((p) => {
    const kind = p.type === 'income' ? 'income' : 'expense';
    const cat = findCategory(p.category, kind) || findCategory(kind === 'income' ? 'Other income' : 'Other expenses', kind);
    const day = isDay(p.date) ? p.date : F.dayKey(new Date());
    const tm = /^\d{1,2}:\d{2}$/.test(p.time || '') ? p.time.padStart(5, '0') : new Date().toTimeString().slice(0, 5);
    return {
      type: ['income', 'expense', 'savings_deposit', 'savings_withdrawal'].includes(p.type) ? p.type : 'expense',
      amount: Math.abs(Number(p.amount)) || 0, description: String(p.description || '').slice(0, 200) || 'Transaction',
      category_id: p.type === 'income' || p.type === 'expense' ? (cat ? cat.id : null) : null,
      workspace_id: writeWs(p.profile ? (findWs(p.profile) !== 'all' ? findWs(p.profile) : null) : null), occurred_at: `${day}T${tm}`, payment_method: p.payment_method || null, notes: p.notes || null, source: 'ai',
    };
  });
}

/**
 * Run one user turn. `history` is the Anthropic-format message list (mutated in place).
 * Calls onEvent({type:'tool', name}) while working, and returns {text, proposals}.
 */
export async function ask(history, userText, onEvent = () => {}) {
  history.push({ role: 'user', content: userText });
  const proposals = [];
  const ctx = {
    today: F.dayKey(new Date()), now: new Date().toTimeString().slice(0, 5), currency: getCurrency(),
    categories: state.cats.filter((c) => c.kind === 'expense').map((c) => c.name),
    incomeCategories: state.cats.filter((c) => c.kind === 'income').map((c) => c.name),
    model: state.profile?.ai_model || 'claude-haiku-5-5',
    profiles: state.workspaces.filter((w) => w.user_id === state.user.id).map((w) => `${w.name} (${w.kind})`),
    selected: state.ws === 'all' ? 'all profiles combined' : wsName(state.ws),
  };
  for (let step = 0; step < 8; step++) {
    const { data, error } = await sb.functions.invoke(AI_FUNCTION, { body: { messages: history, ...ctx } });
    if (error) {
      let msg = error.message;
      try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (_) {}
      if (/Failed to send|fetch/i.test(msg)) msg = 'Could not reach the AI service. Check your connection.';
      history.pop(); // let the user retry the same question
      throw new Error(msg);
    }
    const content = data.content || [];
    history.push({ role: 'assistant', content });
    const uses = content.filter((b) => b.type === 'tool_use');
    if (data.stop_reason !== 'tool_use' || !uses.length) {
      return { text: content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim(), proposals };
    }
    const results = [];
    for (const u of uses) {
      onEvent({ type: 'tool', name: u.name });
      let out, isErr = false;
      try {
        if (u.name === 'propose_transactions') { const d = draftsFromProposal(u.input); proposals.push(...d); out = { shown_to_user_for_confirmation: d.length, saved: false }; }
        else if (TOOL_IMPL[u.name]) out = TOOL_IMPL[u.name](u.input || {});
        else { out = { error: 'Unknown tool' }; isErr = true; }
      } catch (e) { out = { error: e.message }; isErr = true; }
      results.push({ type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(out), ...(isErr ? { is_error: true } : {}) });
    }
    history.push({ role: 'user', content: results });
  }
  return { text: 'I needed too many steps for that question. Please ask something more specific.', proposals };
}
