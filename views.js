// All dashboard pages. Every figure is computed by finance.js from the rows loaded in store.js.
import { state, V, saveAlertSettings, sendTestAlert, wsCurrency, displayCurrency, ratesInfo, fxMissing, updateWorkspace as updWs, ownWs, isShared, readOnly, wsName, writeWs, partnersOf, partnerName, addPartner, renamePartner, deletePartner, addWorkspace, updateWorkspace, deleteWorkspace, addMember, removeMember, insertTransactions, addTransactions, findCategory, addInvestment, updateInvestment, deleteInvestment, addInvestmentTx, deleteInvestmentTx, setInvestmentPrice,
  setBudget, saveGoal, deleteGoal, saveRecurring, deleteRecurring, updateProfile, addCategory, renameCategory, deleteCategory, deleteSource,
  createImport, finishImport, undoImport, deleteAllMyData, updatePassword } from './store.js';
import * as F from './finance.js';
import { money, signedMoney, pct, plainPct, num, date, dateLong, dateShort, time, monthName, monthShort, esc, TYPE_LABEL, ASSET_LABEL, SOURCE_LABEL, PAYMENT_METHODS, currencySymbol, CURRENCIES } from './fmt.js';
import { icon, chart, C, PALETTE, modal, toast, toastError, busy, confirmDialog, download, toCSV } from './ui.js';
import { txForm, removeTx, ui as appUi, setTheme, render, isAdmin, parseQuick, quickSave, guessCategory, detectPartner } from './app.js';
import { ask, draftsFromProposal } from './ai.js';

// ================= shared helpers =================
const today = () => F.dayKey(new Date());
let deltaSuffix = 'vs last month';
const ymNum = (s) => { const [y, m] = s.split('-').map(Number); return y * 12 + (m - 1); };
const ymStr = (n) => `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
/** Exact dates (from … to), counted day by day, compared with the same number of days before. */
function dateCtx(fromD, toD) {
  if (toD < fromD) [fromD, toD] = [toD, fromD];
  const DAY = 864e5, t0 = Date.parse(fromD + 'T00:00:00Z'), t1 = Date.parse(toD + 'T00:00:00Z');
  const n = Math.round((t1 - t0) / DAY) + 1, iso = (t) => new Date(t).toISOString().slice(0, 10);
  const prev = { from: iso(t0 - n * DAY), to: iso(t0 - DAY) };
  const [y, m] = toD.split('-').map(Number); const td = today();
  const isCurrent = toD >= td && fromD <= td; const asOf = toD > td ? td : toD;
  deltaSuffix = `vs previous ${n} day${n === 1 ? '' : 's'}`;
  const fy = fromD.slice(0, 4), ty = toD.slice(0, 4);
  const label = n === 1 ? date(fromD) : fy === ty ? `${dateShort(fromD)} – ${dateShort(toD)} ${ty}` : `${dateShort(fromD)} ${fy} – ${dateShort(toD)} ${ty}`;
  return { y, m, from: fromD, to: toD, prev, ym: toD.slice(0, 7), prevYm: toD.slice(0, 7), isCurrent, asOf, prevAsOf: prev.to, label, n, days: true, periodWord: n === 1 ? 'on this day' : `in ${n} days` };
}
/** The period chosen at the top: exact dates, or one/several months. */
const periodCtx = (u) => u.dateFrom && u.dateTo ? dateCtx(u.dateFrom, u.dateTo) : monthCtx(u.month, u.monthTo);
/** One month, or several months added together (start month … end month). */
function monthCtx(ym, ymTo = null) {
  let a = ymNum(ym), b = ymTo && /^\d{4}-\d{2}$/.test(ymTo) ? ymNum(ymTo) : a; if (b < a) [a, b] = [b, a];
  const n = b - a + 1; const start = ymStr(a), end = ymStr(b);
  const [y, m] = end.split('-').map(Number);
  const from = F.monthRange(...start.split('-').map(Number)).from, to = F.monthRange(y, m).to;
  const prev = { from: F.monthRange(...ymStr(a - n).split('-').map(Number)).from, to: F.monthRange(...ymStr(a - 1).split('-').map(Number)).to };
  const isCurrent = end === today().slice(0, 7);
  const asOf = isCurrent ? today() : to; const prevAsOf = prev.to;
  const sy = start.slice(0, 4), ey = end.slice(0, 4);
  const label = n === 1 ? monthName(end) : `${sy === ey ? monthName(start).replace(/\s*\d{4}$/, "") : monthName(start)} – ${monthName(end)}`;
  deltaSuffix = n === 1 ? 'vs last month' : `vs previous ${n} months`;
  return { y, m, from, to, prev, ym: end, prevYm: ymStr(b - 1), isCurrent, asOf, prevAsOf, label, n, periodWord: n === 1 ? 'this month' : `in ${n} months` };
}
const catName = (id) => (state.catMap.get(id) || {}).name || '';
const catColor = (name, i) => { const c = state.cats.find((x) => x.name === name); return (c && c.color) || PALETTE[i % PALETTE.length]; };

function delta(p, invert = false, suffix = deltaSuffix) {
  if (p == null || !isFinite(p)) return `<span class="delta">No comparison yet</span>`;
  const good = invert ? p < 0 : p > 0; const cls = Math.abs(p) < 0.05 ? '' : good ? 'up' : 'down';
  return `<span class="delta ${cls}">${p > 0 ? '▲' : p < 0 ? '▼' : '•'} ${pct(p)} <span style="font-weight:500">${suffix}</span></span>`;
}
function kpi({ label, value, d = null, invert = false, ic = 'wallet', sub = '', hero = false, valueCls = '' }) {
  return `<div class="kpi ${hero ? 'hero' : ''}"><div class="lbl"><i>${icon(ic)}</i>${esc(label)}</div>
    <div class="val num ${valueCls}">${value}</div>${d === false ? '' : delta(d, invert)}${sub ? `<span class="sub">${sub}</span>` : ''}</div>`;
}
const plCls = (v) => v == null ? '' : v > 0 ? 'pos' : v < 0 ? 'neg' : '';
function empty(title, text, btn = '') { return `<div class="empty"><b>${esc(title)}</b>${esc(text)}${btn ? `<div style="margin-top:12px">${btn}</div>` : ''}</div>`; }
function head(title, sub, actions = '') { return `<div class="page-head"><div><h1>${esc(title)}</h1>${sub ? `<p>${sub}</p>` : ''}</div><div class="row no-print">${actions}</div></div>`; }
function barRows(list, total, colorFn) {
  if (!list.length) return '';
  const max = Math.max(...list.map((x) => x.amount));
  return list.map((x, i) => `<div class="bar-row"><span><span class="dot" style="background:${colorFn(x.name, i)}"></span>${esc(x.name)} <span class="mute small">${total ? plainPct(x.amount / total * 100) : ''}</span></span><span class="amt">${money(x.amount)}</span><div class="track"><i style="width:${(x.amount / max * 100).toFixed(1)}%;background:${colorFn(x.name, i)}"></i></div></div>`).join('');
}

// ---------- transactions table ----------
function txRows(rows, { group = true, actions = true } = {}) {
  if (!rows.length) return '';
  let html = '', last = '';
  const dayTotals = new Map();
  if (group) for (const t of rows) { const k = F.dayKey(t.occurred_at); const v = dayTotals.get(k) || { in: 0, out: 0 }; if (t.type === 'income') v.in += F.toCents(t.amount); if (t.type === 'expense') v.out += F.toCents(t.amount); dayTotals.set(k, v); }
  for (const t of rows) {
    const k = F.dayKey(t.occurred_at);
    if (group && k !== last) { last = k; const v = dayTotals.get(k);
      html += `<tr class="day"><td colspan="7">${esc(k === today() ? 'Today' : dateLong(k))} <span class="mute" style="float:right;font-weight:500">${v.in ? `<span class="pos">+${money(v.in / 100)}</span> ` : ''}${v.out ? `<span class="neg">−${money(v.out / 100)}</span>` : ''}</span></td></tr>`; }
    const sign = t.type === 'income' || t.type === 'savings_withdrawal' ? '+' : '−';
    const cls = t.type === 'income' ? 'pos' : t.type === 'expense' ? 'neg' : '';
    html += `<tr data-id="${t.id}">
      <td class="hide-m small mute" style="white-space:nowrap">${date(t.occurred_at)}<br>${time(t.occurred_at)}</td>
      <td><div class="desc">${esc(t.description)}${t.attachments?.length ? ` <span class="badge" title="${t.attachments.length} payment proof file${t.attachments.length > 1 ? 's' : ''}" style="padding:1px 6px;display:inline-flex;align-items:center;gap:2px;vertical-align:middle">${icon('clip')}${t.attachments.length > 1 ? t.attachments.length : ''}</span>` : ''}${t.partner_id ? ` <span class="badge" style="background:var(--brand-soft);color:var(--ink)">${esc(partnerName(t.partner_id))}</span>` : ''}<small><span class="only-m">${date(t.occurred_at)} · </span>${esc([catName(t.category_id) || (t.type === 'income' || t.type === 'expense' ? 'No category' : TYPE_LABEL[t.type]), state.ws === 'all' ? wsName(t.workspace_id) : '', t.payment_method, t.income_source_name, t.notes].filter(Boolean).join(' · '))}</small></div></td>
      <td class="hide-m">${esc(catName(t.category_id) || '—')}</td>
      <td class="hide-m small">${esc(t.payment_method || '—')}</td>
      <td class="hide-m"><span class="badge ${t.type === 'income' ? 'income' : t.type === 'expense' ? 'expense' : ''}">${TYPE_LABEL[t.type]}</span>${t.source !== 'manual' ? ` <span class="badge">${SOURCE_LABEL[t.source] || t.source}</span>` : ''}</td>
      <td class="amt ${cls}">${sign}${money(Number(t.amount))}${t.orig_currency ? `<small style="display:block;font-weight:500;color:var(--mute);font-size:11.5px">${money(Number(t.orig_amount), { currency: t.orig_currency })}</small>` : ''}</td>
      ${actions ? `<td class="r hide-m no-print no-ro" style="white-space:nowrap"><button class="btn ghost sm" data-edit="${t.id}" aria-label="Edit">${icon('edit')}</button><button class="btn ghost sm" data-del="${t.id}" aria-label="Delete">${icon('trash')}</button></td>` : '<td class="hide-m"></td>'}
    </tr>`;
  }
  return `<div class="table-wrap"><table class="t stack"><thead><tr><th>Date · time</th><th>Description</th><th>Category</th><th>Payment</th><th>Type</th><th class="r">Amount</th><th></th></tr></thead><tbody>${html}</tbody></table></div>`;
}
function bindTxTable(scope) {
  // The page element is reused between renders: replace the handler instead of stacking a new one each time
  if (scope._txClick) scope.removeEventListener('click', scope._txClick);
  scope._txClick = (e) => {
    const ed = e.target.closest('[data-edit]'), dl = e.target.closest('[data-del]');
    if (ed) { const t = state.txs.find((x) => x.id === ed.dataset.edit); if (t) txForm(t); return; }
    if (dl) { const t = state.txs.find((x) => x.id === dl.dataset.del); if (t) removeTx(t); return; }
    const tr = e.target.closest('tr[data-id]'); if (tr && !readOnly() && window.matchMedia('(max-width:720px)').matches) { const t = state.txs.find((x) => x.id === tr.dataset.id); if (t) txForm(t); }
  };
  scope.addEventListener('click', scope._txClick);
}

// ---------- AI quick add + confirmation card ----------
function proposalCard(drafts, onDone) {
  const wrap = document.createElement('div'); wrap.className = 'confirm';
  const draw = () => {
    wrap.innerHTML = `<h3>${icon('check')} Please confirm before saving</h3>
      ${drafts.map((d, i) => `<div class="item"><div><span class="note">Type</span><br><b>${TYPE_LABEL[d.type]}</b></div><div><span class="note">Amount</span><br><b class="${d.type === 'income' ? 'pos' : d.type === 'expense' ? 'neg' : ''}">${money(d.amount)}</b></div>
        <div><span class="note">Description</span><br>${esc(d.description)}</div><div><span class="note">Category</span><br>${esc(catName(d.category_id) || '—')}</div>
        <div><span class="note">Date</span><br>${date(d.occurred_at)} ${esc(d.occurred_at.slice(11, 16))}</div>${d.payment_method ? `<div><span class="note">Payment</span><br>${esc(d.payment_method)}</div>` : ''}
        <div class="row"><button class="btn sm" data-edit="${i}">${icon('edit')}Edit</button><button class="btn sm ghost" data-drop="${i}">Remove</button></div></div>`).join('')}
      <div class="row"><button class="btn primary" data-ok>${icon('check')}Confirm and save ${drafts.length > 1 ? drafts.length + ' entries' : ''}</button><button class="btn" data-cancel>Discard</button></div>`;
  };
  draw();
  wrap.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.cancel != null) { wrap.innerHTML = '<span class="note">Discarded — nothing was saved.</span>'; onDone && onDone(false); }
    if (b.dataset.drop != null) { drafts.splice(+b.dataset.drop, 1); if (!drafts.length) { wrap.innerHTML = '<span class="note">Nothing to save.</span>'; return; } draw(); }
    if (b.dataset.edit != null) { const d = drafts.splice(+b.dataset.edit, 1)[0]; txForm(null, { ...d, occurred_at: new Date(d.occurred_at).toISOString() }); if (!drafts.length) wrap.innerHTML = '<span class="note">Opened in the form — save it there.</span>'; else draw(); }
    if (b.dataset.ok != null) {
      try { await busy(b, () => insertTransactions(drafts.map((d) => ({ ...d, occurred_at: new Date(d.occurred_at) })))); wrap.innerHTML = `<span class="pos" style="font-weight:600">${icon('check')} Saved ${drafts.length} transaction${drafts.length > 1 ? 's' : ''}. Your dashboard is updated.</span>`; toast('Saved'); onDone && onDone(true); }
      catch (err) { /* toast shown */ }
    }
  });
  return wrap;
}
let viewPartner = '', quickWs = null;
function quickAdd(container) {
  if (state.ws !== 'all' && !isShared(state.ws)) quickWs = state.ws; else if (!quickWs || !ownWs().some((w) => w.id === quickWs)) quickWs = writeWs();
  const wsId = quickWs; const plist = partnersOf(wsId); const mine = ownWs();
  if (viewPartner && viewPartner !== 'none' && !plist.some((p) => p.id === viewPartner)) viewPartner = '';
  const M = periodCtx(appUi);
  container.innerHTML = `<form class="quick" id="qa">${icon('plus')}<input type="text" id="qaIn" maxlength="300" autocomplete="off" placeholder="5300 Facebook ads  ·  +8000 Daraz order for income" aria-label="Amount and what for"><button class="btn primary sm" type="submit" aria-label="Save">${icon('check')}</button></form>
    <div id="qaAsk"></div>
    <div id="qaOut" class="note" style="margin-top:6px;min-height:1.2em"></div>
    ${state.ws === 'all' && mine.length > 1 ? `<div class="chips" id="qaW" style="margin-top:4px"><span class="note" style="align-self:center">Profile:</span>${mine.map((w) => `<button type="button" class="chip ${w.id === wsId ? 'on' : ''}" data-w="${w.id}">${esc(w.name)}</button>`).join('')}</div>` : ''}
    ${plist.length ? `<div class="chips" id="qaP" style="margin-top:8px"><span class="note" style="align-self:center">Show expenses of:</span><button type="button" class="chip ${!viewPartner ? 'on' : ''}" data-v="">Everyone</button>${plist.map((p) => `<button type="button" class="chip ${viewPartner === p.id ? 'on' : ''}" data-v="${p.id}">${esc(p.name)}</button>`).join('')}<button type="button" class="chip ${viewPartner === 'none' ? 'on' : ''}" data-v="none">Business only</button><button type="button" class="chip no-ro" id="qaPEdit" title="Rename, add or remove partners">${icon('edit')} Edit partners</button></div>
      <div id="qaView"></div>` : ''}`;
  const f = container.querySelector('#qa'), out = container.querySelector('#qaOut'), ask = container.querySelector('#qaAsk');
  // --- partner view: their total and list for the selected month
  const drawView = () => {
    const box = container.querySelector('#qaView'); if (!box) return;
    if (!viewPartner) { box.innerHTML = ''; return; }
    const rows = V(wsId, displayCurrency()).txs.filter((t) => t.type === 'expense' && F.inRange(t, M.from, M.to) && (viewPartner === 'none' ? !t.partner_id : t.partner_id === viewPartner))
      .sort((x, y) => (x.occurred_at < y.occurred_at ? 1 : -1));
    const total = rows.reduce((a, t) => a + F.toCents(t.amount), 0) / 100; const name = viewPartner === 'none' ? 'Business (no partner)' : partnerName(viewPartner);
    box.innerHTML = `<div class="card" style="margin-top:10px"><div class="card-head"><div><h2>${esc(name)} — ${esc(M.label)}</h2><p>${rows.length} expense${rows.length === 1 ? '' : 's'} · total <b class="neg">${money(total)}</b></p></div><span class="row">${viewPartner !== 'none' ? `<button type="button" class="btn sm no-ro" id="qaRen">${icon('edit')}Rename</button>` : ''}<button type="button" class="btn sm" id="qaAll">See all in Transactions</button></span></div>
      ${rows.length ? txRows(rows.slice(0, 15), { group: false }) : `<p class="mute" style="margin:0">No expenses on ${esc(name)} in ${esc(M.label)}.</p>`}${rows.length > 15 ? '<p class="note">Showing the latest 15.</p>' : ''}</div>`;
    const ren = box.querySelector('#qaRen');
    if (ren) ren.onclick = () => { const p = state.partners.find((x) => x.id === viewPartner); if (!p) return;
      textPrompt('Rename partner', 'Name', p.name, async (n) => { await renamePartner(p.id, n); toast(`Renamed to ${n}`); quickAdd(container); }); };
    box.querySelector('#qaAll').onclick = () => { Object.assign(txFilter, { from: M.from, to: M.to, type: 'expense', cat: '', pay: '', q: '', partner: viewPartner }); if (location.hash === '#transactions') render(); else location.hash = 'transactions'; };
  };
  drawView();
  container.querySelectorAll('#qaW [data-w]').forEach((b) => b.onclick = () => { quickWs = b.dataset.w; viewPartner = ''; const v = f.qaIn.value; quickAdd(container); const i = container.querySelector('#qaIn'); i.value = v; i.dispatchEvent(new Event('input')); i.focus(); });
  const pe = container.querySelector('#qaPEdit'); if (pe) pe.onclick = () => partnersDialog(wsId);
  container.querySelectorAll('#qaP [data-v]').forEach((b) => b.onclick = () => { viewPartner = b.dataset.v; container.querySelectorAll('#qaP [data-v]').forEach((x) => x.classList.toggle('on', x === b)); drawView(); });
  const hint = () => { ask.innerHTML = ''; const q = parseQuick(f.qaIn.value); const c = q && q.description ? guessCategory(q.description, q.type) : null;
    const pn = q && q.type === 'expense' ? (detectPartner(q.description, wsId) || {}).name : '';
    out.textContent = !f.qaIn.value.trim() ? '' : q && q.description ? `${q.type === 'income' ? 'Income' : 'Expense'} ${money(q.amount, { currency: displayCurrency() })}${displayCurrency() !== wsCurrency(wsId) ? ' (saved in ' + wsCurrency(wsId) + ')' : ''} · ${q.description}${c ? ' · ' + c.name : ''}${pn ? ' · on ' + pn : ''} · ${wsName(wsId)}${q.type === 'expense' && plist.length && !pn ? ' — press Enter, then choose whose expense' : ''}` : 'Type the amount, then what it was for.'; };
  f.qaIn.oninput = hint;
  const save = async (text, partner) => {
    try { await quickSave(text, partner, wsId); f.qaIn.value = ''; out.textContent = ''; ask.innerHTML = ''; const el = document.getElementById('qaIn'); if (el) el.focus(); }
    catch (err) { out.textContent = err.message; }
  };
  f.onsubmit = async (e) => {
    e.preventDefault(); const text = f.qaIn.value.trim(); if (!text) return;
    const q = parseQuick(text);
    // Expense in a profile with partners and no name typed: ask whose expense it is
    if (q && q.description && q.type === 'expense' && plist.length && !detectPartner(q.description, wsId)) {
      const order = viewPartner && viewPartner !== 'none' ? [...plist.filter((p) => p.id === viewPartner), ...plist.filter((p) => p.id !== viewPartner)] : plist;
      ask.innerHTML = `<div class="confirm" style="margin-top:10px;gap:8px"><b>Whose expense is ${money(q.amount, { currency: displayCurrency() })} · ${esc(q.description)}?</b>
        <div class="chips">${order.map((p) => `<button type="button" class="chip" data-ask="${p.id}" style="font-weight:600">${esc(p.name)}</button>`).join('')}<button type="button" class="chip" data-ask="none">Business</button><button type="button" class="btn ghost sm" data-ask="cancel">Cancel</button></div></div>`;
      ask.querySelectorAll('[data-ask]').forEach((b) => b.onclick = () => { const v = b.dataset.ask; if (v === 'cancel') { ask.innerHTML = ''; f.qaIn.focus(); return; } ask.querySelectorAll('button').forEach((x) => x.disabled = true); save(text, v); });
      ask.querySelector('[data-ask]').focus();
      return;
    }
    await busy(f.querySelector('button'), () => save(text, null)).catch(() => {});
  };
}

// ================= OVERVIEW =================
/** All profiles: one total at today's rate, then each profile on its own in its own currency. */
function profileTotals(M) {
  const to = displayCurrency(); const ws = ownWs(); if (!ws.length) return '';
  const rows = ws.map((w) => {
    const own = F.summarize(V(w.id, wsCurrency(w.id)).txs, state.catMap, M.from, M.to);
    const conv = F.summarize(V(w.id, to).txs, state.catMap, M.from, M.to);
    return { w, cur: wsCurrency(w.id), own, conv };
  });
  const T = rows.filter((r) => r.w.in_total !== false).reduce((t, r) => ({ income: t.income + r.conv.income, expenses: t.expenses + r.conv.expenses }), { income: 0, expenses: 0 }); T.net = T.income - T.expenses;
  const line = (label, v, cls, cur, conv) => `<div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline;padding:3px 0"><span class="mute small">${label}</span><span class="amt ${cls}" style="text-align:right">${v}${conv != null ? `<small style="display:block;font-weight:500;color:var(--mute);font-size:11.5px">≈ ${conv}</small>` : ''}</span></div>`;
  return `<div class="card"><div class="card-head"><div><h2>Total · all profiles · ${esc(M.label)}</h2><p>Everything added together in ${esc(to)} at today's exchange rate</p></div></div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px">${[['Earnings', money(T.income, { currency: to }), 'pos'], ['Expenses', money(T.expenses, { currency: to }), 'neg'], ['Net profit', signedMoney(T.net), plCls(T.net)]].map(([l, v, c]) => `<div style="background:var(--bg-soft, rgba(127,127,127,.08));border-radius:12px;padding:10px 12px;display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap"><span class="mute small">${l}</span><b class="amt ${c}" style="font-size:20px">${v}</b></div>`).join('')}</div>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px;margin-bottom:16px">
      ${rows.map((r) => { const c = r.cur !== to; const net = r.own.income - r.own.expenses, cnet = r.conv.income - r.conv.expenses;
        const inT = r.w.in_total !== false;
        return `<div class="card" data-ws="${r.w.id}" style="cursor:pointer;margin:0;padding:14px 16px;${inT ? '' : 'opacity:.6;border-style:dashed'}"><div style="display:flex;align-items:center;gap:6px;margin-bottom:6px"><span class="dot" style="background:${r.w.color || C.brand()}"></span><b style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.w.name)}</b><span class="badge">${esc(r.cur)}</span></div>
          ${line('Earnings', money(r.own.income, { currency: r.cur }), 'pos')}
          ${line('Expenses', money(r.own.expenses, { currency: r.cur }), 'neg')}
          ${line('Net profit', (net > 0 ? '+' : net < 0 ? '−' : '') + money(Math.abs(net), { currency: r.cur }), plCls(net))}
          <label class="small" data-intotal="${r.w.id}" style="display:flex;align-items:center;gap:8px;margin-top:8px;padding-top:8px;border-top:1px solid var(--line, rgba(127,127,127,.2));cursor:pointer"><input type="checkbox" ${inT ? 'checked' : ''} style="width:18px;height:18px;margin:0"><span>${inT ? 'Counted in total' : '<b>Not counted</b> in total'}</span></label>
        </div>`; }).join('')}
    </div>`;
}
function overview(page, u) {
  const M = periodCtx(u);
  const s = F.summarize(V().txs, state.catMap, M.from, M.to), ps = F.summarize(V().txs, state.catMap, M.prev.from, M.prev.to);
  const b = F.balances(V().opening, V().txs, V().invTxs, M.isCurrent ? null : M.asOf), pb = F.balances(V().opening, V().txs, V().invTxs, M.prevAsOf);
  const pf = M.isCurrent ? F.portfolio(V().invs, V().invTxs, V().prices) : F.portfolio(V().invs, V().invTxs, V().prices, M.asOf);
  const ppf = F.portfolio(V().invs, V().invTxs, V().prices, M.prevAsOf);
  const prevHasVal = ppf.count && ppf.missingPrices < ppf.count;
  const alerts = budgetRows(M.ym).filter((x) => x.status === 'over' || x.status === 'warning');
  const recent = V().txs.filter((t) => F.inRange(t, M.from, M.to)).slice(0, 8);
  const hasAny = V().txs.length || V().invs.length;
  page.innerHTML = `${head(`${esc(wsLabel())} · ${M.label}`, M.isCurrent ? `Your money at a glance — ${dateLong(today())}` : `Figures for ${M.label}; balances as of ${date(M.to)}`)}
    ${fxNote()}
    ${state.ws === 'all' ? profileTotals(M) : ''}
    <div id="qaBox" class="no-ro"></div>
    <div class="kpis">
      ${kpi({ label: `Income ${M.periodWord}`, value: money(s.income), d: F.pctChange(s.income, ps.income), ic: 'income' })}
      ${kpi({ label: `Expenses ${M.periodWord}`, value: money(s.expenses), d: F.pctChange(s.expenses, ps.expenses), invert: true, ic: 'expenses' })}
      ${kpi({ label: `Net profit ${M.periodWord}`, value: signedMoney(s.net), d: F.pctChange(s.net, ps.net), ic: 'profit', valueCls: plCls(s.net) })}
      ${kpi({ label: 'Total savings', value: money(b.savings), d: F.pctChange(b.savings, pb.savings), ic: 'piggy' })}
      ${kpi({ label: 'Investment value', value: pf.count ? money(pf.currentValue) : '—', d: prevHasVal ? F.pctChange(pf.currentValue, ppf.currentValue) : null, ic: 'investments', sub: pf.missingPrices ? `${pf.missingPrices} without a current price` : pf.count ? 'Prices entered manually' : 'No investments yet' })}
      ${kpi({ label: 'Investment profit / loss', value: pf.count && pf.count > pf.missingPrices ? signedMoney(pf.profitLoss) : '—', d: prevHasVal ? F.pctChange(pf.profitLoss, ppf.profitLoss) : null, ic: 'profit', valueCls: plCls(pf.profitLoss), sub: pf.roiPct != null ? `ROI ${pct(pf.roiPct)}` : '' })}
      ${kpi({ label: 'Available balance', value: money(b.available), d: F.pctChange(b.available, pb.available), ic: 'wallet', hero: true, sub: M.isCurrent ? 'Cash after savings & investments' : `At ${date(M.to)}` })}
    </div>
    ${!hasAny ? `<div class="card">${empty('Start by adding your first transaction', 'Use the box above, the Add button, or import a CSV from your bank in Settings → Financial Data Collector.', '<a class="btn primary" href="#settings">Open the data collector</a>')}</div>` : ''}
    <div class="split">
      <div class="card"><div class="card-head"><div><h2>Income vs expenses</h2><p>Last 12 months</p></div></div><div class="chart"><canvas id="c12"></canvas></div></div>
      <div class="card"><div class="card-head"><div><h2>Where it went</h2><p>${esc(M.label)} spending by category</p></div></div>
        ${s.expenses ? `<div class="chart sm"><canvas id="cpie"></canvas></div>` : empty('No expenses', 'Nothing spent in this month yet.')}</div>
    </div>
    <div class="split">
      <div class="card"><div class="card-head"><div><h2>Daily cash flow</h2><p>Running net (income − expenses) through ${esc(M.label)}</p></div></div><div class="chart"><canvas id="cflow"></canvas></div></div>
      <div class="card"><div class="card-head"><h2>Budget alerts</h2><a class="btn sm" href="#budgets">Budgets</a></div>
        ${alerts.length ? alerts.map((a) => `<div class="bar-row"><span>${esc(budgetLabel(a))} <span class="badge ${a.status === 'over' ? 'expense' : 'warn'}">${a.status === 'over' ? 'Over budget' : 'Close to limit'}</span></span><span class="amt">${money(a.actual)} / ${money(a.target)}</span><div class="track"><i class="${a.status}" style="width:${Math.min(100, a.pct).toFixed(1)}%"></i></div></div>`).join('')
          : `<p class="mute" style="margin:0">${V().budgets.length || state.ws === 'all' ? 'All budgets are on track.' : 'No budgets set yet.'}</p>`}
        <div class="mini" style="margin-top:14px"><div><span>Savings rate</span><b>${s.savingsRate == null ? '—' : plainPct(s.savingsRate)}</b></div><div><span>Avg. daily spend</span><b>${money(s.avgDailyExpense)}</b></div></div>
      </div>
    </div>
    <div class="card"><div class="card-head"><div><h2>Recent transactions</h2><p>${esc(M.label)}</p></div><a class="btn sm" href="#transactions">See all</a></div>
      ${recent.length ? txRows(recent, { group: false }) : empty(`No transactions in ${M.label}`, 'Add one with the box at the top, or pick another month at the top.')}</div>`;
  quickAdd(page.querySelector('#qaBox')); bindTxTable(page);
  page.querySelectorAll('[data-ws]').forEach((tr) => tr.onclick = (e) => { if (e.target.closest('[data-intotal]')) return; appUi.switchWs(tr.dataset.ws); });
  page.querySelectorAll('[data-intotal] input').forEach((cb) => cb.onchange = async () => { const id = cb.closest('[data-intotal]').dataset.intotal; cb.disabled = true;
    try { await updateWorkspace(id, { in_total: cb.checked }); toast(cb.checked ? `${wsName(id)} is counted in the total again.` : `${wsName(id)} is no longer counted in the total.`); } catch (e) { cb.checked = !cb.checked; cb.disabled = false; toastError(e); } });
  const ser = F.monthlySeries(V().txs, M.y, M.m, 12);
  chart('c12', { type: 'bar', data: { labels: ser.map((x) => monthShort(x.month)), datasets: [
    { label: 'Income', data: ser.map((x) => x.income), backgroundColor: C.pos(), borderRadius: 6, maxBarThickness: 22 },
    { label: 'Expenses', data: ser.map((x) => x.expense), backgroundColor: C.neg(), borderRadius: 6, maxBarThickness: 22 }] } });
  if (s.expenses) chart('cpie', { type: 'doughnut', data: { labels: s.expenseByCategory.map((x) => x.name), datasets: [{ data: s.expenseByCategory.map((x) => x.amount), backgroundColor: s.expenseByCategory.map((x, i) => catColor(x.name, i)), borderWidth: 0 }] }, options: { plugins: { legend: { position: 'right' } } } });
  const days = F.eachDay(M.from, M.isCurrent ? today() : M.to); let run = 0; const byDay = new Map(s.byDay.map((d) => [d.date, d]));
  chart('cflow', { type: 'line', data: { labels: days.map((d) => d.slice(8)), datasets: [
    { label: 'Running net', data: days.map((d) => { const v = byDay.get(d); if (v) run += F.toCents(v.income) - F.toCents(v.expense); return run / 100; }), borderColor: C.brand(), backgroundColor: 'transparent', tension: .3, pointRadius: 0, borderWidth: 2.5, fill: false },
    { label: 'Spent that day', type: 'bar', data: days.map((d) => (byDay.get(d) || {}).expense || 0), backgroundColor: C.neg() + '55', borderRadius: 4, maxBarThickness: 10 }] } });
}
function budgetRows(ym) {
  if (state.ws !== 'all') { const d = V(); return F.budgetProgress(d.budgets, state.catMap, d.txs, d.invTxs, ym); }
  return ownWs().flatMap((w) => { const d = V(w.id, displayCurrency()); return F.budgetProgress(d.budgets, state.catMap, d.txs, d.invTxs, ym).map((r) => ({ ...r, ws: w.name })); });
}
function budgetLabel(r) { return (r.ws ? r.ws + ' · ' : '') + { category: r.label, spending_limit: 'Monthly spending limit', income_target: 'Income target', savings_target: 'Savings target', investment_target: 'Investment contributions' }[r.kind]; }
export function fxNote() {
  const to = displayCurrency();
  const curs = state.ws === 'all' ? [...new Set(ownWs().map((w) => wsCurrency(w.id)))] : [wsCurrency(state.ws)];
  if (curs.every((c) => c === to)) return '';
  const info = ratesInfo(); const miss = curs.filter((c) => fxMissing.has(c));
  const today = info ? curs.filter((c) => c !== to).map((c) => `1 ${c} = ${num(1 * ((info.rates[to] || 0) / (info.rates[c] || 1)), 4)} ${to}`).join(' · ') : '';
  return `<div class="card no-print" style="padding:10px 14px;background:${miss.length ? 'var(--warn-soft)' : 'var(--brand-soft)'};border-color:transparent;box-shadow:none"><span class="small">`
    + `Shown in <b>${esc(to)}</b>, converted at today's exchange rate${today ? ` (${today})` : ''}${info ? `, updated ${date(info.updated)}` : ''}. `
    + `The profile itself still records in ${curs.length === 1 ? `its own currency (${esc(curs[0])})` : 'their own currencies'}; change that in Settings → Profiles.`
    + `${miss.length ? ` No rate found for ${esc(miss.join(', '))}.` : ''}</span></div>`;
}
const wsLabel = () => state.ws === 'all' ? 'All profiles' : wsName(state.ws) + (isShared(state.ws) ? ' (shared with you · view only)' : '');
const wsSelect = (sel) => `<label class="field">Profile<select name="workspace_id">${ownWs().map((w) => `<option value="${w.id}" ${w.id === (sel || writeWs()) ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select></label>`;
export { wsSelect };

// ================= TRANSACTIONS =================
const txFilter = { from: null, to: null, type: '', cat: '', pay: '', q: '', partner: '', limit: 200 };
function transactions(page, u) {
  { const M = periodCtx(u); const k = M.from + '|' + M.to; if (txFilter.sync !== k) { txFilter.sync = k; txFilter.from = M.from; txFilter.to = M.to; } } // follow the month/dates picked at the top
  const f = txFilter;
  let rows = V().txs.filter((t) => { const k = F.dayKey(t.occurred_at); return (!f.from || k >= f.from) && (!f.to || k <= f.to); });
  if (f.type) rows = rows.filter((t) => t.type === f.type);
  if (f.cat) rows = rows.filter((t) => t.category_id === f.cat);
  if (f.pay) rows = rows.filter((t) => (t.payment_method || '') === f.pay);
  const plist = V().partners; if (f.partner && f.partner !== 'none' && !plist.some((p) => p.id === f.partner)) f.partner = '';
  if (f.partner === 'none') rows = rows.filter((t) => t.type === 'expense' && !t.partner_id); else if (f.partner) rows = rows.filter((t) => t.partner_id === f.partner);
  if (f.q) { const q = f.q.toLowerCase(); rows = rows.filter((t) => `${t.description} ${t.notes || ''} ${catName(t.category_id)} ${t.income_source_name || ''}`.toLowerCase().includes(q)); }
  const inc = rows.reduce((a, t) => a + (t.type === 'income' ? F.toCents(t.amount) : 0), 0), exp = rows.reduce((a, t) => a + (t.type === 'expense' ? F.toCents(t.amount) : 0), 0);
  const pays = [...new Set(V().txs.map((t) => t.payment_method).filter(Boolean))].sort();
  page.innerHTML = `${head('Daily Financial Activity', `${esc(wsLabel())} — every income, expense and savings movement`)}
    ${fxNote()}
    <div id="qaBox" class="no-ro"></div>
    <div class="card no-print"><div class="row" style="align-items:flex-end">
      <label class="field">From<input type="date" id="fFrom" value="${f.from || ''}"></label>
      <label class="field">To<input type="date" id="fTo" value="${f.to || ''}"></label>
      <label class="field">Type<select id="fType"><option value="">All</option>${Object.entries(TYPE_LABEL).map(([k, l]) => `<option value="${k}" ${f.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field">Category<select id="fCat"><option value="">All</option>${state.cats.map((c) => `<option value="${c.id}" ${f.cat === c.id ? 'selected' : ''}>${esc(c.name)}${c.kind === 'income' ? ' (income)' : ''}</option>`).join('')}</select></label>
      <label class="field">Payment<select id="fPay"><option value="">All</option>${pays.map((p) => `<option ${f.pay === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></label>
      ${plist.length ? `<label class="field">Partner<select id="fPartner"><option value="">All</option><option value="none" ${f.partner === 'none' ? 'selected' : ''}>Business (no partner)</option>${plist.map((p) => `<option value="${p.id}" ${f.partner === p.id ? 'selected' : ''}>${esc(p.name)}${state.ws === 'all' ? ' · ' + esc(wsName(p.workspace_id)) : ''}</option>`).join('')}</select></label>` : ''}
      <label class="field" style="flex:1 1 180px">Search<input type="search" id="fQ" value="${esc(f.q)}" placeholder="Description, notes…"></label>
      <div class="seg" id="fQuick"><button data-q="today">Today</button><button data-q="week">This week</button><button data-q="month">This month</button><button data-q="year">This year</button><button data-q="all">All</button></div>
    </div></div>
    <div class="card"><div class="card-head"><div><h2>${rows.length} transaction${rows.length === 1 ? '' : 's'}${f.partner && f.partner !== 'none' ? ' on ' + esc(partnerName(f.partner)) : f.partner === 'none' ? ' (business, no partner)' : ''}</h2><p><span class="pos">In ${money(inc / 100)}</span> · <span class="neg">Out ${money(exp / 100)}</span> · Net <b class="${plCls(inc - exp)}">${signedMoney((inc - exp) / 100)}</b></p></div>
      <div class="row no-print no-ro"><a class="btn sm" href="#settings" id="goImport">${icon('upload')}Import CSV</a><button class="btn sm" id="exp">${icon('download')}Export CSV</button><button class="btn sm primary" id="add">${icon('plus')}Add</button></div></div>
      ${rows.length ? txRows(rows.slice(0, f.limit)) : empty('No transactions match', 'Change the filters or add a transaction.')}
      ${rows.length > f.limit ? `<div style="text-align:center;margin-top:12px"><button class="btn" id="more">Show ${Math.min(200, rows.length - f.limit)} more</button></div>` : ''}
    </div>`;
  quickAdd(page.querySelector('#qaBox')); bindTxTable(page);
  const set = (k, v) => { f[k] = v; f.limit = 200; render(); };
  page.querySelector('#fFrom').onchange = (e) => set('from', e.target.value || null);
  page.querySelector('#fTo').onchange = (e) => set('to', e.target.value || null);
  page.querySelector('#fType').onchange = (e) => set('type', e.target.value);
  page.querySelector('#fCat').onchange = (e) => set('cat', e.target.value);
  page.querySelector('#fPay').onchange = (e) => set('pay', e.target.value);
  const fp = page.querySelector('#fPartner'); if (fp) fp.onchange = (e) => set('partner', e.target.value);
  let qt; page.querySelector('#fQ').oninput = (e) => { clearTimeout(qt); qt = setTimeout(() => { set('q', e.target.value); const el = document.getElementById('fQ'); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }, 300); };
  page.querySelector('#fQuick').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; const d = today();
    const r = { today: { from: d, to: d }, week: F.weekRange(d), month: monthCtx(d.slice(0, 7)), year: F.yearRange(+d.slice(0, 4)), all: { from: null, to: null } }[b.dataset.q];
    f.from = r.from; f.to = r.to; f.limit = 200; render(); };
  page.querySelector('#add').onclick = () => txForm();
  page.querySelector('#goImport').onclick = (e) => { e.preventDefault(); importDialog(); };
  const more = page.querySelector('#more'); if (more) more.onclick = () => { f.limit += 200; render(); };
  page.querySelector('#exp').onclick = () => { download(`transactions-${f.from || 'all'}-${f.to || ''}.csv`, txCSV(rows)); toast('CSV downloaded'); };
}
function txCSV(rows) {
  return toCSV([['Date', 'Time', 'Description', 'Amount', 'Type', 'Category', 'Partner', 'Profile', 'Income source', 'Payment method', 'Notes', 'Source'],
    ...rows.map((t) => [date(t.occurred_at), time(t.occurred_at), t.description, num(Number(t.amount), 2).replace(/\./g, ''), TYPE_LABEL[t.type], catName(t.category_id), partnerName(t.partner_id), wsName(t.workspace_id), t.income_source_name || '', t.payment_method || '', t.notes || '', SOURCE_LABEL[t.source] || t.source])]);
}

// ================= INCOME =================
let incomeView = '12m';
function income(page, u) {
  const M = periodCtx(u);
  const s = F.summarize(V().txs, state.catMap, M.from, M.to), ps = F.summarize(V().txs, state.catMap, M.prev.from, M.prev.to);
  const series = incomeView === 'year' ? F.monthlySeries(V().txs, M.y, 12, 12) : F.monthlySeries(V().txs, M.y, M.m, 12);
  const yearTotal = F.summarize(V().txs, state.catMap, `${M.y}-01-01`, `${M.y}-12-31`).income;
  const weeks = F.byWeek(V().txs, M.from, M.to);
  const last6 = F.monthlySeries(V().txs, M.y, M.m, 6).reverse();
  const sources = s.incomeBySource.length ? s.incomeBySource : s.incomeByCategory;
  page.innerHTML = `${fxNote()}${head('Monthly Earnings', `${esc(wsLabel())} · ${esc(M.label)} · change the month at the top to see any month and year`)}
    <div class="kpis">
      ${kpi({ label: `Income in ${M.label}`, value: money(s.income), d: F.pctChange(s.income, ps.income), ic: 'income', hero: true })}
      ${kpi({ label: 'Average daily income', value: money(s.avgDailyIncome), d: false, ic: 'calendar', sub: `Over ${s.daysCounted} day${s.daysCounted === 1 ? '' : 's'}` })}
      ${kpi({ label: 'Best earning day', value: s.bestEarningDay ? money(s.bestEarningDay.amount) : '—', d: false, ic: 'profit', sub: s.bestEarningDay ? dateLong(s.bestEarningDay.date) : 'No income yet' })}
      ${kpi({ label: `Income in ${M.y}`, value: money(yearTotal), d: false, ic: 'wallet', sub: 'Year to date' })}
    </div>
    <div class="split">
      <div class="card"><div class="card-head"><div><h2>Income by day</h2><p>${esc(M.label)}</p></div></div>${s.income ? '<div class="chart"><canvas id="cDay"></canvas></div>' : empty('No income this month', 'Add income with the Add button or tell the AI assistant.')}</div>
      <div class="card"><div class="card-head"><div><h2>Income sources</h2><p>${s.incomeBySource.length ? 'By source' : 'By category'}</p></div></div>
        ${sources.length ? `<div class="chart sm"><canvas id="cSrc"></canvas></div><div style="margin-top:10px">${barRows(sources, s.income, (n, i) => PALETTE[i % PALETTE.length])}</div>` : empty('Nothing yet', 'Sources appear when you record income.')}</div>
    </div>
    <div class="split">
      <div class="card"><div class="card-head"><div><h2>Income trend</h2><p>${incomeView === 'year' ? `January – December ${M.y}` : 'Last 12 months'}</p></div>
        <div class="seg" id="iv"><button data-v="12m" class="${incomeView === '12m' ? 'on' : ''}">Last 12 months</button><button data-v="year" class="${incomeView === 'year' ? 'on' : ''}">Year ${M.y}</button></div></div>
        <div class="chart"><canvas id="cTrend"></canvas></div></div>
      <div class="card"><div class="card-head"><div><h2>By week</h2><p>Monday–Sunday weeks in ${esc(M.label)}</p></div></div>
        ${weeks.length ? `<div class="stat-list">${weeks.map((w) => `<div class="stat"><span>Week of ${dateShort(w.week)}</span><b class="pos">${money(w.income)}</b></div>`).join('')}</div>` : empty('No weekly data', 'Nothing recorded this month.')}</div>
    </div>
    <div class="card"><div class="card-head"><div><h2>Compared with previous months</h2></div></div>
      <div class="table-wrap"><table class="t"><thead><tr><th>Month</th><th class="r">Income</th><th class="r">Change</th><th class="r">Expenses</th><th class="r">Net</th></tr></thead><tbody>
      ${last6.map((x, i) => { const prev = last6[i + 1]; const ch = prev ? F.pctChange(x.income, prev.income) : null;
        return `<tr><td>${monthName(x.month)}</td><td class="amt pos">${money(x.income)}</td><td class="r ${ch == null ? 'mute' : ch >= 0 ? 'pos' : 'neg'}">${pct(ch)}</td><td class="amt neg">${money(x.expense)}</td><td class="amt ${plCls(x.net)}">${signedMoney(x.net)}</td></tr>`; }).join('')}
      </tbody></table></div></div>`;
  page.querySelector('#iv').onclick = (e) => { const b = e.target.closest('button'); if (b) { incomeView = b.dataset.v; render(); } };
  const days = F.eachDay(M.from, M.to); const bd = new Map(s.byDay.map((d) => [d.date, d.income]));
  if (s.income) chart('cDay', { type: 'bar', data: { labels: days.map((d) => +d.slice(8)), datasets: [{ label: 'Income', data: days.map((d) => bd.get(d) || 0), backgroundColor: C.pos(), borderRadius: 5, maxBarThickness: 16 }] }, options: { plugins: { legend: { display: false } } } });
  if (sources.length) chart('cSrc', { type: 'doughnut', data: { labels: sources.map((x) => x.name), datasets: [{ data: sources.map((x) => x.amount), backgroundColor: sources.map((x, i) => PALETTE[i % PALETTE.length]), borderWidth: 0 }] }, options: { plugins: { legend: { display: false } } } });
  chart('cTrend', { type: 'line', data: { labels: series.map((x) => monthShort(x.month)), datasets: [{ label: 'Income', data: series.map((x) => x.income), borderColor: C.pos(), backgroundColor: C.pos() + '22', fill: true, tension: .3, pointRadius: 3 }] }, options: { plugins: { legend: { display: false } } } });
}

// ================= EXPENSES =================
function expenses(page, u) {
  const M = periodCtx(u); const d = today();
  const s = F.summarize(V().txs, state.catMap, M.from, M.to), ps = F.summarize(V().txs, state.catMap, M.prev.from, M.prev.to);
  const tday = F.summarize(V().txs, state.catMap, d, d), wk = F.weekRange(d), tw = F.summarize(V().txs, state.catMap, wk.from, wk.to);
  const prog = budgetRows(M.ym);
  const limit = prog.find((x) => x.kind === 'spending_limit');
  const catBud = new Map(prog.filter((x) => x.kind === 'category').map((x) => [x.label, x]));
  const allCats = state.cats.filter((c) => c.kind === 'expense').map((c) => ({ name: c.name, amount: (s.expenseByCategory.find((x) => x.name === c.name) || {}).amount || 0 }));
  for (const x of s.expenseByCategory) if (!allCats.find((c) => c.name === x.name)) allCats.push(x);
  allCats.sort((a, b) => b.amount - a.amount);
  page.innerHTML = `${head('Daily Spending Analysis', `${esc(wsLabel())} · ${esc(M.label)}`)}
    ${fxNote()}
    <div class="kpis">
      ${kpi({ label: "Today's spending", value: money(tday.expenses), d: false, ic: 'calendar', sub: dateLong(d) })}
      ${kpi({ label: "This week's spending", value: money(tw.expenses), d: false, ic: 'calendar', sub: `${dateShort(wk.from)} – ${dateShort(wk.to)}` })}
      ${kpi({ label: `Spent in ${M.label}`, value: money(s.expenses), d: F.pctChange(s.expenses, ps.expenses), invert: true, ic: 'expenses' })}
      ${kpi({ label: 'Average daily spending', value: money(s.avgDailyExpense), d: F.pctChange(s.avgDailyExpense, ps.avgDailyExpense), invert: true, ic: 'profit' })}
      ${kpi({ label: 'Highest spending day', value: s.mostExpensiveDay ? money(s.mostExpensiveDay.amount) : '—', d: false, ic: 'expenses', sub: s.mostExpensiveDay ? dateLong(s.mostExpensiveDay.date) : 'No spending yet' })}
      ${kpi({ label: 'Biggest category', value: s.expenseByCategory[0] ? esc(s.expenseByCategory[0].name) : '—', d: false, ic: 'budgets', sub: s.expenseByCategory[0] ? `${money(s.expenseByCategory[0].amount)} · ${plainPct(s.expenseByCategory[0].amount / s.expenses * 100)} of spending` : '' })}
      ${kpi({ label: 'Remaining monthly budget', value: limit ? money(limit.remaining) : '—', d: false, ic: 'wallet', hero: true, valueCls: limit && limit.remaining < 0 ? 'neg' : '', sub: limit ? `of ${money(limit.target)} spending limit` : '<a href="#budgets" style="color:inherit">Set a spending limit</a>' })}
    </div>
    <div class="split">
      <div class="card"><div class="card-head"><div><h2>Spending trend</h2><p>Per day in ${esc(M.label)}, with the daily average</p></div></div><div class="chart"><canvas id="cTr"></canvas></div></div>
      <div class="card"><div class="card-head"><div><h2>By category</h2><p>Share of ${money(s.expenses)}</p></div></div>${s.expenses ? '<div class="chart sm"><canvas id="cPie"></canvas></div>' : empty('No spending', 'Nothing spent this month.')}</div>
    </div>
    <div class="split">
      <div class="card"><div class="card-head"><div><h2>Categories and budgets</h2><p>Tap a category to see its transactions</p></div><a class="btn sm" href="#budgets">Edit budgets</a></div>
        ${allCats.map((c, i) => { const bgt = catBud.get(c.name); const w = bgt ? Math.min(100, bgt.pct) : s.expenses ? c.amount / Math.max(...allCats.map((x) => x.amount), 1) * 100 : 0;
          return `<div class="bar-row" style="cursor:pointer" data-cat="${esc(c.name)}"><span><span class="dot" style="background:${catColor(c.name, i)}"></span>${esc(c.name)}${bgt ? ` <span class="badge ${bgt.status === 'over' ? 'expense' : bgt.status === 'warning' ? 'warn' : 'ok'}">${bgt.status === 'over' ? 'Over' : bgt.status === 'warning' ? '80%+' : 'On track'}</span>` : ''}</span>
            <span class="amt">${money(c.amount)}${bgt ? `<span class="mute" style="font-weight:500"> / ${money(bgt.target)}</span>` : ''}</span><div class="track"><i class="${bgt ? bgt.status : ''}" style="width:${w.toFixed(1)}%;${bgt ? '' : `background:${catColor(c.name, i)}`}"></i></div></div>`; }).join('')}</div>
      ${V().partners.length ? `<div class="card"><div class="card-head"><div><h2>Expenses by partner</h2><p>${esc(M.label)} · tap a name to see their expenses</p></div></div>
        ${(() => { const m = new Map(); for (const t of V().txs) if (t.type === 'expense' && F.inRange(t, M.from, M.to)) { const k = t.partner_id || ''; m.set(k, (m.get(k) || 0) + F.toCents(t.amount)); }
          const rows = [...V().partners.map((p) => ({ id: p.id, name: p.name + (state.ws === 'all' ? ' · ' + wsName(p.workspace_id) : ''), amount: (m.get(p.id) || 0) / 100 })), { id: 'none', name: 'Business (no partner)', amount: (m.get('') || 0) / 100 }];
          const max = Math.max(1, ...rows.map((r) => r.amount));
          return rows.map((r, i) => `<div class="bar-row" style="cursor:pointer" data-partner="${r.id}"><span><span class="dot" style="background:${PALETTE[i % PALETTE.length]}"></span>${esc(r.name)}</span><span class="amt">${money(r.amount)}</span><div class="track"><i style="width:${(r.amount / max * 100).toFixed(1)}%;background:${PALETTE[i % PALETTE.length]}"></i></div></div>`).join('')
            + `<div class="stat" style="margin-top:6px"><span><b>Total expenses</b></span><b>${money(s.expenses)}</b></div>`; })()}</div>` : ''}
      <div class="card"><div class="card-head"><h2>Payment methods</h2></div>
        ${s.expenseByPaymentMethod.length ? `<div class="stat-list">${s.expenseByPaymentMethod.map((x) => `<div class="stat"><span>${esc(x.name)}</span><b>${money(x.amount)}</b></div>`).join('')}</div>` : empty('Nothing yet', '')}</div>
    </div>`;
  page.querySelectorAll('[data-partner]').forEach((el) => el.onclick = () => { Object.assign(txFilter, { from: M.from, to: M.to, type: 'expense', cat: '', pay: '', q: '', partner: el.dataset.partner }); location.hash = 'transactions'; });
  page.querySelectorAll('[data-cat]').forEach((el) => el.onclick = () => { const c = state.cats.find((x) => x.name === el.dataset.cat); Object.assign(txFilter, { from: M.from, to: M.to, type: 'expense', cat: c ? c.id : '', pay: '', q: '', partner: '' }); location.hash = 'transactions'; });
  const days = F.eachDay(M.from, M.to); const bd = new Map(s.byDay.map((x) => [x.date, x.expense]));
  chart('cTr', { type: 'bar', data: { labels: days.map((x) => +x.slice(8)), datasets: [
    { label: 'Spent', data: days.map((x) => bd.get(x) || 0), backgroundColor: C.neg(), borderRadius: 5, maxBarThickness: 16 },
    { label: 'Daily average', type: 'line', data: days.map(() => s.avgDailyExpense), borderColor: C.ink(), borderDash: [5, 5], pointRadius: 0, borderWidth: 1.5 }] } });
  if (s.expenses) chart('cPie', { type: 'doughnut', data: { labels: s.expenseByCategory.map((x) => x.name), datasets: [{ data: s.expenseByCategory.map((x) => x.amount), backgroundColor: s.expenseByCategory.map((x, i) => catColor(x.name, i)), borderWidth: 0 }] }, options: { plugins: { legend: { position: 'right' } } } });
}

// ================= INVESTMENTS =================
function investments(page) {
  const p = F.portfolio(V().invs, V().invTxs, V().prices);
  const byType = new Map(); for (const r of p.rows) if (!r.missingPrice) byType.set(ASSET_LABEL[r.asset_type], (byType.get(ASSET_LABEL[r.asset_type]) || 0) + r.currentValue);
  page.innerHTML = `${head('Investments', `${esc(wsLabel())} — stocks, ETFs, crypto, gold, real estate and more`, `<button class="btn primary no-ro" id="addInv">${icon('plus')}Add investment</button>`)}
    <div class="kpis">
      ${kpi({ label: 'Total invested', value: money(p.totalInvested), d: false, ic: 'wallet', sub: `Put in ${money(p.totalCashIn)} · taken out ${money(p.totalCashOut)}` })}
      ${kpi({ label: 'Current portfolio value', value: money(p.currentValue), d: false, ic: 'investments', hero: true, sub: p.missingPrices ? `${p.missingPrices} investment${p.missingPrices > 1 ? 's' : ''} without a current price — not counted` : 'Sum of current values' })}
      ${kpi({ label: 'Total profit / loss', value: p.count > p.missingPrices ? signedMoney(p.profitLoss) : '—', d: false, ic: 'profit', valueCls: plCls(p.profitLoss), sub: 'Current value + sales − money put in' })}
      ${kpi({ label: 'ROI', value: p.roiPct == null ? '—' : pct(p.roiPct), d: false, ic: 'profit', valueCls: plCls(p.roiPct), sub: 'Profit/loss ÷ money put in × 100' })}
    </div>
    <div class="card" style="background:var(--warn-soft);border-color:transparent"><p style="margin:0" class="small">${icon('sparkle')} <b>Prices are entered by you.</b> No live market data is connected, so the app never shows invented prices: each value is labelled with the date you last updated it.</p></div>
    <div style="display:grid;gap:20px">
      <div class="card"><div class="card-head"><h2>Holdings</h2><span class="note">Click an investment for history, buys/sells and price updates</span></div>
        ${p.rows.length ? `<div class="table-wrap"><table class="t stack"><thead><tr><th>Investment</th><th class="r">Quantity</th><th class="r">Invested</th><th class="r">Current price</th><th class="r">Value</th><th class="r">P/L</th><th class="r">Return</th></tr></thead><tbody>
          ${p.rows.map((r) => `<tr data-inv="${r.id}" style="cursor:pointer"><td><div class="desc">${esc(r.name)}<small>${ASSET_LABEL[r.asset_type]}${r.symbol ? ' · ' + esc(r.symbol) : ''} · ${r.missingPrice ? '<span class="tag-manual">No price yet</span>' : `${r.priceSource === 'api' ? 'Market data' : 'Manually updated'} ${r.priceUpdatedAt ? date(r.priceUpdatedAt) : ''}`}</small></div></td>
            <td class="r num hide-m">${r.quantity == null ? '—' : num(r.quantity, 8)}</td><td class="amt hide-m">${money(r.investedCapital)}</td><td class="r num hide-m">${r.currentPrice == null ? '—' : money(r.currentPrice)}</td>
            <td class="amt">${r.currentValue == null ? '—' : money(r.currentValue)}</td><td class="amt ${plCls(r.profitLoss)}">${r.profitLoss == null ? '—' : signedMoney(r.profitLoss)}</td><td class="r num ${plCls(r.returnPct)} hide-m">${pct(r.returnPct)}</td></tr>`).join('')}
          </tbody></table></div>` : empty('No investments yet', 'Add your first stock, ETF, crypto, gold or property.', `<button class="btn primary no-ro" id="addInv2">${icon('plus')}Add investment</button>`)}</div>
      <div class="card"><div class="card-head"><h2>Allocation by asset type</h2></div>${byType.size ? '<div class="chart sm"><canvas id="cAlloc"></canvas></div>' : empty('No values yet', 'Allocation appears once current prices are entered.')}</div>
    </div>`;
  const add = () => invForm(); page.querySelector('#addInv').onclick = add; const a2 = page.querySelector('#addInv2'); if (a2) a2.onclick = add;
  page.querySelectorAll('[data-inv]').forEach((tr) => tr.onclick = () => invDetail(tr.dataset.inv));
  if (byType.size) chart('cAlloc', { type: 'doughnut', data: { labels: [...byType.keys()], datasets: [{ data: [...byType.values()], backgroundColor: PALETTE, borderWidth: 0 }] } });
}
function invForm() {
  modal({ title: 'Add investment', body: `<form id="invf" class="grid2">
      ${wsSelect()}<label class="field">Name<input type="text" name="name" maxlength="100" required placeholder="e.g. Vanguard FTSE All-World"></label>
      <label class="field">Type<select name="asset_type">${Object.entries(ASSET_LABEL).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
      <label class="field">Symbol (optional)<input type="text" name="symbol" maxlength="20" placeholder="VWCE, BTC…"></label>
      <label class="field" style="grid-column:1/-1">How do you track it?<select name="tracking"><option value="units">Units × price (stocks, ETFs, crypto, gold)</option><option value="value">Total value only (real estate, funds, other)</option></select></label>
      <p class="note" style="grid-column:1/-1;margin:0">Next you'll add the purchase: date, quantity, price and fees.</p></form>`,
    foot: '<button class="btn" data-close>Cancel</button><button class="btn primary" id="sv">Continue</button>',
    onMount: (ov, close) => { const f = ov.querySelector('#invf'); f.asset_type.onchange = () => { f.tracking.value = ['real_estate', 'other'].includes(f.asset_type.value) ? 'value' : 'units'; };
      ov.querySelector('#sv').onclick = (e) => busy(e.currentTarget, async () => { const v = Object.fromEntries(new FormData(f).entries()); if (!v.name.trim()) throw new Error('Enter a name.'); const inv = await addInvestment(v); close(); opForm(inv, v.tracking === 'units' ? 'buy' : 'deposit', true); }).catch(() => {}); } });
}
function opForm(inv, kind = 'buy', first = false) {
  const units = inv.tracking === 'units';
  const kinds = units ? [['buy', 'Buy / additional purchase'], ['sell', 'Sell']] : [['deposit', 'Deposit / purchase'], ['withdrawal', 'Withdrawal / sale']];
  modal({ title: `${first ? 'Initial purchase — ' : ''}${inv.name}`, body: `<form id="opf" class="grid2">
      <label class="field" style="grid-column:1/-1">Operation<select name="kind">${kinds.map(([k, l]) => `<option value="${k}" ${k === kind ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field">Date<input type="date" name="day" value="${today()}" required></label>
      ${units ? `<label class="field">Quantity<input type="number" name="quantity" step="any" min="0" inputmode="decimal" required></label>
      <label class="field">Price per unit (${currencySymbol(wsCurrency(inv.workspace_id))})<input type="number" name="price" step="any" min="0" inputmode="decimal" required></label>` : ''}
      <label class="field">Amount (${currencySymbol(wsCurrency(inv.workspace_id))})<input type="number" name="amount" step="0.01" min="0" inputmode="decimal" required>${units ? '<span class="note">Filled from quantity × price — edit if different</span>' : ''}</label>
      <label class="field">Fees (${currencySymbol(wsCurrency(inv.workspace_id))})<input type="number" name="fees" step="0.01" min="0" value="0" inputmode="decimal"></label>
      <label class="field" style="grid-column:1/-1;display:flex;flex-direction:row;align-items:center;gap:8px;color:var(--ink)"><input type="checkbox" name="affects" checked style="width:18px;height:18px"> Paid from / returned to my available balance</label>
      <label class="field" style="grid-column:1/-1">Notes<input type="text" name="notes" maxlength="300"></label></form>`,
    foot: `<button class="btn" data-close>${first ? 'Skip' : 'Cancel'}</button><button class="btn primary" id="sv">Save</button>`,
    onMount: (ov, close) => { const f = ov.querySelector('#opf');
      if (units) { const calc = () => { const q = +f.quantity.value, pr = +f.price.value; if (q > 0 && pr >= 0) f.amount.value = (Math.round(q * pr * 100) / 100).toFixed(2); }; f.quantity.oninput = calc; f.price.oninput = calc; }
      ov.querySelector('#sv').onclick = (e) => busy(e.currentTarget, async () => { const v = Object.fromEntries(new FormData(f).entries());
        if (v.amount === '' || isNaN(+v.amount)) throw new Error('Enter the amount.');
        await addInvestmentTx({ investment_id: inv.id, kind: v.kind, occurred_at: new Date(v.day + 'T12:00'), quantity: v.quantity, price: v.price ?? null, amount: v.amount, fees: v.fees || 0, affects_balance: !!f.affects.checked, notes: v.notes });
        if (first && units && v.price && inv.current_price == null) await setInvestmentPrice(inv, { price: v.price });
        close(); toast('Saved'); if (first && !units) priceForm(V().invs.find((x) => x.id === inv.id) || inv); }).catch(() => {}); } });
}
function priceForm(inv) {
  const units = inv.tracking === 'units';
  modal({ title: `Update ${units ? 'price' : 'value'} — ${inv.name}`, body: `<form id="pf"><label class="field">${units ? 'Current price per unit' : 'Current total value'} (${currencySymbol(wsCurrency(inv.workspace_id))})<input type="number" name="v" step="any" min="0" inputmode="decimal" required value="${units ? inv.current_price ?? '' : inv.current_value ?? ''}"></label>
      <p class="note">Saved as “manually updated” today and kept in this investment's price history.</p></form>`,
    foot: '<button class="btn" data-close>Cancel</button><button class="btn primary" id="sv">Save</button>',
    onMount: (ov, close) => { ov.querySelector('#sv').onclick = (e) => busy(e.currentTarget, async () => { const v = ov.querySelector('[name=v]').value; if (v === '') throw new Error('Enter a value.'); await setInvestmentPrice(inv, units ? { price: v } : { value: v }); close(); toast('Updated'); }).catch(() => {}); } });
}
function invDetail(id) {
  const inv = V().invs.find((x) => x.id === id); if (!inv) return;
  const r = F.investmentStats(inv, V().invTxs);
  const hist = V().invTxs.filter((t) => t.investment_id === id).slice().reverse();
  const prices = V().prices.filter((p) => p.investment_id === id).slice().reverse().slice(0, 12);
  modal({ title: inv.name, wide: true, body: `
    <div class="mini">
      ${inv.tracking === 'units' ? `<div><span>Quantity</span><b>${num(r.quantity, 8)}</b></div><div><span>Avg. buy price</span><b>${money(r.avgBuyPrice)}</b></div><div><span>Current price</span><b>${r.currentPrice == null ? '—' : money(r.currentPrice)}</b><small>${r.priceUpdatedAt ? 'Manually updated ' + date(r.priceUpdatedAt) : 'No price yet'}</small></div>` : `<div><span>Current value</span><b>${r.currentValue == null ? '—' : money(r.currentValue)}</b><small>${r.priceUpdatedAt ? 'Manually updated ' + date(r.priceUpdatedAt) : 'No value yet'}</small></div>`}
      <div><span>Money put in</span><b>${money(r.cashIn)}</b></div><div><span>Money taken out</span><b>${money(r.cashOut)}</b></div>
      <div><span>Current value</span><b>${r.currentValue == null ? '—' : money(r.currentValue)}</b></div>
      <div><span>Profit / loss</span><b class="${plCls(r.profitLoss)}">${r.profitLoss == null ? '—' : signedMoney(r.profitLoss)}</b><small>${pct(r.returnPct)}</small></div>
    </div>
    <div class="row no-ro"><button class="btn primary sm" id="op">${icon('plus')}Add buy / sell / deposit / withdrawal</button><button class="btn sm" id="pr">${icon('edit')}Update ${inv.tracking === 'units' ? 'price' : 'value'}</button></div>
    <h3>Investment history</h3>
    ${hist.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Date</th><th>Operation</th><th class="r">Qty</th><th class="r">Price</th><th class="r">Amount</th><th class="r">Fees</th><th></th></tr></thead><tbody>
      ${hist.map((t) => `<tr><td>${date(t.occurred_at)}</td><td>${{ buy: 'Buy', sell: 'Sell', deposit: 'Deposit', withdrawal: 'Withdrawal' }[t.kind]}${t.affects_balance ? '' : ' <span class="badge">not from balance</span>'}</td><td class="r num">${t.quantity == null ? '—' : num(+t.quantity, 8)}</td><td class="r num">${t.price == null ? '—' : money(+t.price)}</td><td class="amt">${money(+t.amount)}</td><td class="r num">${money(+t.fees)}</td><td class="r"><button class="btn ghost sm" data-dop="${t.id}" aria-label="Delete">${icon('trash')}</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="mute">No operations yet.</p>'}
    ${prices.length ? `<h3>Price history</h3><div class="stat-list">${prices.map((p) => `<div class="stat"><span>${date(p.recorded_at)} · ${p.source === 'api' ? 'Market data' : 'Manual'}</span><b>${p.price != null ? money(+p.price) + ' / unit' : money(+p.value)}</b></div>`).join('')}</div>` : ''}`,
    foot: `<button class="btn danger left no-ro" id="delInv">${icon('trash')}Delete investment</button><button class="btn" data-close>Close</button>`,
    onMount: (ov, close) => {
      const orig = state.invs.find((x) => x.id === id) || inv;
      ov.querySelector('#op').onclick = () => { close(); opForm(orig, orig.tracking === 'units' ? 'buy' : 'deposit'); };
      ov.querySelector('#pr').onclick = () => { close(); priceForm(orig); };
      ov.querySelectorAll('[data-dop]').forEach((b) => b.onclick = async () => { if (await confirmDialog('Delete this operation?', 'Totals will be recalculated.')) { try { await deleteInvestmentTx(b.dataset.dop); close(); invDetail(id); } catch (e) { toastError(e); } } });
      ov.querySelector('#delInv').onclick = async () => { close(); if (await confirmDialog(`Delete ${inv.name}?`, 'This removes the investment with all its operations and price history. It cannot be undone.')) { try { await deleteInvestment(id); toast('Investment deleted'); } catch (e) { toastError(e); } } };
    } });
}

// ================= BUDGETS =================
let budgetScope = 'default';
function budgets(page, u) {
  const M = monthCtx(u.dateTo ? u.dateTo.slice(0, 7) : (u.monthTo || u.month)); // budgets are per month: the last month picked
  const prog = budgetRows(M.ym);
  const find = (kind, cat = null) => { const month = budgetScope === 'month' ? `${M.ym}-01` : null; return state.budgets.filter((b) => b.workspace_id === state.ws).find((b) => b.kind === kind && (b.category_id || null) === cat && (b.month ? String(b.month).slice(0, 10) : null) === month); };
  const val = (kind, cat) => { const b = find(kind, cat); return b ? Number(b.amount) : ''; };
  const targets = [['income_target', 'Monthly income target'], ['spending_limit', 'Monthly spending limit'], ['savings_target', 'Savings target'], ['investment_target', 'Investment contribution target']];
  const canEdit = state.ws !== 'all' && !readOnly();
  page.innerHTML = `${head('Budgets', `${esc(wsLabel())} · ${esc(M.label)} — progress and warnings`)}
    ${canEdit ? alertCard(state.ws) : ''}
    <div class="split even">
      <div class="card"><div class="card-head"><div><h2>Progress in ${esc(M.label)}</h2><p>Warnings at 80% of a limit</p></div></div>
        ${prog.length ? prog.sort((a, b) => (b.pct || 0) - (a.pct || 0)).map((r) => `<div class="bar-row"><span>${esc(budgetLabel(r))} ${r.status === 'over' ? '<span class="badge expense">Over budget</span>' : r.status === 'warning' ? '<span class="badge warn">Close to limit</span>' : r.status === 'reached' ? '<span class="badge ok">Reached</span>' : ''}${r.isMonthSpecific ? ' <span class="badge">This month only</span>' : ''}</span>
          <span class="amt">${money(r.actual)} <span class="mute" style="font-weight:500">/ ${money(r.target)}</span></span><div class="track"><i class="${r.status}" style="width:${Math.min(100, r.pct || 0).toFixed(1)}%"></i></div>
          <span class="small mute" style="grid-column:1/-1">${r.kind === 'category' || r.kind === 'spending_limit' ? (r.remaining >= 0 ? `${money(r.remaining)} left` : `${money(-r.remaining)} over`) : (r.remaining > 0 ? `${money(r.remaining)} to go` : 'Target reached')}</span></div>`).join('')
          : empty('No budgets yet', 'Set targets and limits on the right.')}
      </div>
      ${!canEdit ? `<div class="card">${empty(readOnly() ? 'View only' : 'Pick a profile to set its budgets', readOnly() ? 'This profile was shared with you read-only.' : 'Budgets belong to one profile. Choose Personal or a business in the profile switcher at the top.')}</div>` : `<div class="card"><div class="card-head"><div><h2>Set budgets for ${esc(wsName(state.ws))}</h2><p>In ${esc(wsCurrency(state.ws))} · leave empty or 0 to remove</p></div>
        <div class="seg" id="scope"><button data-s="default" class="${budgetScope === 'default' ? 'on' : ''}">Every month</button><button data-s="month" class="${budgetScope === 'month' ? 'on' : ''}">Only ${esc(M.label)}</button></div></div>
        <form id="bf" class="grid2">
          ${targets.map(([k, l]) => `<label class="field">${l}<input type="number" min="0" step="1" inputmode="decimal" data-kind="${k}" value="${val(k, null)}"></label>`).join('')}
          <h3 style="grid-column:1/-1;margin-top:8px">Category budgets</h3>
          ${state.cats.filter((c) => c.kind === 'expense').map((c) => `<label class="field">${esc(c.name)}<input type="number" min="0" step="1" inputmode="decimal" data-kind="category" data-cat="${c.id}" value="${val('category', c.id)}"></label>`).join('')}
        </form>
        <div class="row" style="margin-top:14px;justify-content:flex-end"><button class="btn primary" id="saveB">Save budgets</button></div></div>`}
    </div>
    <div class="card"><div class="card-head"><div><h2>Financial goals</h2><p>Things you're saving towards</p></div><button class="btn sm no-ro" id="addG">${icon('plus')}Add goal</button></div>
      ${V().goals.length ? V().goals.map((g) => { const p = Math.min(100, g.saved_amount / g.target_amount * 100); const left = g.target_date ? Math.max(0, Math.ceil((F.parseDay(g.target_date) - F.parseDay(today())) / (30.44 * 86400000))) : null; const need = left ? (g.target_amount - g.saved_amount) / left : null;
        return `<div class="bar-row" data-g="${g.id}" style="cursor:pointer"><span><b>${esc(g.name)}</b>${state.ws === 'all' ? ` <span class="badge">${esc(wsName(g.workspace_id))}</span>` : ''} ${g.target_date ? `<span class="mute small">by ${date(g.target_date)}</span>` : ''}</span><span class="amt">${money(+g.saved_amount)} / ${money(+g.target_amount)}</span><div class="track"><i class="${p >= 100 ? 'reached' : ''}" style="width:${p.toFixed(1)}%"></i></div>${need > 0 ? `<span class="small mute" style="grid-column:1/-1">Save about ${money(need)} per month to reach it on time</span>` : ''}</div>`; }).join('') : empty('No goals yet', 'Add a goal like “Emergency fund €5.000”.')}</div>`;
  if (canEdit) bindAlertCard(page, state.ws);
  if (canEdit) {
  page.querySelector('#scope').onclick = (e) => { const b = e.target.closest('button'); if (b) { budgetScope = b.dataset.s; render(); } };
  page.querySelector('#saveB').onclick = (e) => busy(e.currentTarget, async () => {
    const month = budgetScope === 'month' ? `${M.ym}-01` : null;
    for (const inp of page.querySelectorAll('#bf input')) {
      const kind = inp.dataset.kind, cat = inp.dataset.cat || null; const cur = find(kind, cat); const v = inp.value === '' ? null : Number(inp.value);
      if (v != null && (!isFinite(v) || v < 0)) throw new Error('Budgets must be positive numbers.');
      if ((cur ? Number(cur.amount) : null) === (v || null)) continue;
      await setBudget({ kind, category_id: cat, month, amount: v });
    }
    toast('Budgets saved');
  }).catch(() => {});
  }
  page.querySelector('#addG').onclick = () => goalForm();
  page.querySelectorAll('[data-g]').forEach((el) => el.onclick = () => !readOnly() && goalForm(state.goals.find((g) => g.id === el.dataset.g)));
}
function alertCard(wsId) {
  const s = state.alertSettings.find((x) => x.workspace_id === wsId) || { emails: [], warn_pct: 80, enabled: true };
  const log = state.alertLog.filter((x) => x.workspace_id === wsId).slice(0, 8);
  const lv = { warning: '⚠️ Warning', reached: '🚨 Limit reached', test: 'Test' };
  return `<div class="card"><div class="card-head"><div><h2>Email alerts</h2><p>Get an email when ${esc(wsName(wsId))} is close to or over a monthly limit (spending limit or a category budget). Each alert is sent once per limit per month.</p></div></div>
    <form id="alf" class="grid2">
      <label class="field" style="grid-column:1/-1">Send alerts to (up to 5, separated by commas)<input type="text" name="emails" value="${esc((s.emails || []).join(', '))}" placeholder="you@example.com, partner@example.com" autocomplete="off"></label>
      <label class="field">Warn me at<select name="warn_pct">${[70, 75, 80, 85, 90, 95].map((p) => `<option value="${p}" ${Number(s.warn_pct) === p ? 'selected' : ''}>${p}% of the limit</option>`).join('')}</select></label>
      <label class="field" style="flex-direction:row;display:flex;align-items:center;gap:8px;color:var(--ink);margin-top:22px"><input type="checkbox" name="enabled" ${s.enabled ? 'checked' : ''} style="width:18px;height:18px"> Alerts on</label>
      <div class="row" style="grid-column:1/-1;justify-content:flex-end"><button type="button" class="btn" id="alTest">Send a test email</button><button class="btn primary" type="submit">Save alerts</button></div>
    </form>
    ${!state.budgets.some((b) => b.workspace_id === wsId && (b.kind === 'spending_limit' || b.kind === 'category')) ? '<p class="note" style="margin:10px 0 0">Set a monthly spending limit or a category budget below — alerts are sent for those.</p>' : ''}
    ${log.length ? `<h3 style="margin-top:14px">Recent alerts</h3><div class="stat-list">${log.map((a) => `<div class="stat"><span>${lv[a.level] || a.level} · ${esc(a.label || '')}${a.limit_amount ? ` · ${money(+a.spent, { currency: wsCurrency(wsId) })} of ${money(+a.limit_amount, { currency: wsCurrency(wsId) })}` : ''}<br><small class="mute">${date(a.created_at)} ${time(a.created_at)} → ${esc((a.emails || []).join(', '))}</small></span><span class="badge ${a.status === 'sent' ? 'ok' : a.status === 'failed' ? 'expense' : ''}" title="${esc(a.error || '')}">${a.status === 'sent' ? 'Sent' : a.status === 'failed' ? 'Not sent' : 'Sending'}</span></div>`).join('')}</div>
      ${log.some((a) => a.status === 'failed') ? `<p class="note neg" style="margin:6px 0 0">${esc(log.find((a) => a.status === 'failed').error || 'Email could not be sent.')}</p>` : ''}` : ''}
  </div>`;
}
function bindAlertCard(page, wsId) {
  const f = page.querySelector('#alf'); if (!f) return;
  f.onsubmit = (e) => { e.preventDefault(); busy(f.querySelector('[type=submit]'), () => saveAlertSettings(wsId, { emails: f.emails.value, warn_pct: f.warn_pct.value, enabled: f.enabled.checked })).then(() => toast('Email alerts saved')).catch(() => {}); };
  page.querySelector('#alTest').onclick = (e) => busy(e.currentTarget, async () => {
    await saveAlertSettings(wsId, { emails: f.emails.value, warn_pct: f.warn_pct.value, enabled: f.enabled.checked });
    await sendTestAlert(wsId); toast('Test email sent — check the inbox (and spam folder)');
  }).catch(() => {});
}
function goalForm(g = null) {
  modal({ title: g ? 'Edit goal' : 'New goal', body: `<form id="gf" class="grid2">${wsSelect(g?.workspace_id)}<label class="field">Name<input type="text" name="name" maxlength="100" value="${esc(g?.name || '')}" required></label>
    <label class="field">Target (${currencySymbol(wsCurrency(g?.workspace_id || writeWs()))})<input type="number" name="target_amount" min="1" step="0.01" value="${g?.target_amount ?? ''}" required></label><label class="field">Saved so far (${currencySymbol(wsCurrency(g?.workspace_id || writeWs()))})<input type="number" name="saved_amount" min="0" step="0.01" value="${g?.saved_amount ?? 0}"></label>
    <label class="field">Target date (optional)<input type="date" name="target_date" value="${g?.target_date || ''}"></label></form>`,
    foot: `${g ? `<button class="btn danger left" id="dg">${icon('trash')}Delete</button>` : ''}<button class="btn" data-close>Cancel</button><button class="btn primary" id="sg">Save</button>`,
    onMount: (ov, close) => { ov.querySelector('#sg').onclick = (e) => busy(e.currentTarget, async () => { await saveGoal({ ...Object.fromEntries(new FormData(ov.querySelector('#gf')).entries()), id: g?.id }); close(); toast('Goal saved'); }).catch(() => {});
      if (g) ov.querySelector('#dg').onclick = async () => { close(); if (await confirmDialog('Delete goal?', g.name)) deleteGoal(g.id).catch(toastError); }; } });
}

// ================= AI ASSISTANT =================
const chatState = { history: [], items: [] };
const SUGGEST = ['How much did I earn this month?', 'How much did I spend today?', 'How much did I spend this week?', 'What is my total income this year?', 'What was my most expensive day?', 'Which category am I spending the most money on?',
  'How much profit did I make this month?', 'How much money did I invest?', 'What is my total investment profit?', 'How much money do I have left?', 'Compare my earnings this month with last month.', 'How much can I save if I reduce my daily expenses by €10?'];
function assistant(page) {
  page.innerHTML = `${head('AI Financial Assistant', 'Answers come only from your own records. It never invents numbers — if data is missing, it tells you.', `<button class="btn sm" id="clr">New chat</button>`)}
    <div class="card" style="display:grid;gap:14px">
      <div class="chat" id="chat" aria-live="polite"></div>
      <div class="chips" id="chips">${SUGGEST.map((s) => `<button class="chip">${esc(s)}</button>`).join('')}</div>
      <form class="quick" id="cf">${icon('sparkle')}<input type="text" id="cin" maxlength="1000" placeholder="Ask about your money, or log something: “I spent €35 on groceries today”" aria-label="Message"><button class="btn primary sm" type="submit">${icon('send')}</button></form>
      <p class="note" style="margin:0">Model: ${esc(state.profile.ai_model)} (change in Settings). Your question and the figures it looks up are sent to Anthropic to generate the answer.</p>
    </div>`;
  const box = page.querySelector('#chat');
  const add = (cls, text) => { const d = document.createElement('div'); d.className = 'msg ' + cls; d.textContent = text; box.appendChild(d); box.scrollTop = 1e9; return d; };
  if (!chatState.items.length) chatState.items.push({ cls: 'ai', text: `Ciao! Ask me anything about your income, spending, savings or investments — I'll calculate it from your records. You can also tell me about a new expense or income and I'll prepare it for you to confirm.` });
  for (const it of chatState.items) { if (it.drafts) { if (!it.done) box.appendChild(proposalCard(it.drafts, (ok) => { it.done = true; chatState.items.push({ cls: 'ai', text: ok ? 'Saved ✓ Your dashboard has been updated.' : 'OK — nothing was saved.' }); })); } else add(it.cls, it.text); }
  page.querySelector('#chips').hidden = chatState.items.length > 2;
  page.querySelector('#clr').onclick = () => { chatState.history = []; chatState.items = []; render(); };
  const f = page.querySelector('#cf');
  const send = async (text) => {
    if (!text.trim()) return; page.querySelector('#chips').hidden = true;
    chatState.items.push({ cls: 'me', text }); add('me', text);
    const st = add('status', 'Looking at your data…'); const btn = f.querySelector('button'); btn.disabled = true;
    const names = { financial_summary: 'Calculating totals…', compare_periods: 'Comparing periods…', query_transactions: 'Searching transactions…', get_balances: 'Checking balances…', get_investments: 'Checking investments…', get_budgets: 'Checking budgets…', calculate: 'Doing the maths…', propose_transactions: 'Preparing a transaction for you to confirm…' };
    try {
      const r = await ask(chatState.history, text, (ev) => { st.textContent = names[ev.name] || 'Working…'; });
      st.remove();
      if (r.text) { chatState.items.push({ cls: 'ai', text: r.text }); add('ai', r.text); }
      if (r.proposals.length) { const it = { drafts: r.proposals }; chatState.items.push(it); box.appendChild(proposalCard(it.drafts, (ok) => { it.done = true; chatState.items.push({ cls: 'ai', text: ok ? 'Saved ✓ Your dashboard has been updated.' : 'OK — nothing was saved.' }); })); box.scrollTop = 1e9; }
    } catch (e) { st.remove(); const m = e.message || String(e); chatState.items.push({ cls: 'ai err', text: m }); add('ai err', /AI key/.test(m) ? m + ' Add it in Supabase → Edge Functions → Secrets.' : m); }
    finally { btn.disabled = false; }
  };
  f.onsubmit = (e) => { e.preventDefault(); const t = f.cin.value; f.cin.value = ''; send(t); };
  page.querySelector('#chips').onclick = (e) => { const b = e.target.closest('.chip'); if (b) send(b.textContent); };
  f.cin.focus();
}

// ================= REPORTS =================
const rep = { kind: 'monthly', anchor: null };
function reportRange() {
  const a = rep.anchor || today();
  if (rep.kind === 'daily') return { from: a, to: a, label: dateLong(a) };
  if (rep.kind === 'weekly') { const w = F.weekRange(a); return { ...w, label: `Week ${date(w.from)} – ${date(w.to)}` }; }
  if (rep.kind === 'annual') { const y = +a.slice(0, 4); return { ...F.yearRange(y), label: `Year ${y}` }; }
  const M = monthCtx(a.slice(0, 7)); return { from: M.from, to: M.to, label: M.label };
}
function reports(page) {
  const R = reportRange(); const s = F.summarize(V().txs, state.catMap, R.from, R.to);
  const b0 = F.balances(V().opening, V().txs, V().invTxs, F.addDays(R.from, -1)), b1 = F.balances(V().opening, V().txs, V().invTxs, R.to);
  const p0 = F.portfolio(V().invs, V().invTxs, V().prices, F.addDays(R.from, -1)), p1 = F.portfolio(V().invs, V().invTxs, V().prices, R.to >= today() ? null : R.to);
  const rows = V().txs.filter((t) => F.inRange(t, R.from, R.to));
  const annual = rep.kind === 'annual';
  const series = annual ? F.monthlySeries(V().txs, +R.from.slice(0, 4), 12, 12) : null;
  page.innerHTML = `${fxNote()}${head('Financial Reports', `${esc(wsLabel())} · ${esc(R.label)}`, `<button class="btn sm" id="csvR">${icon('download')}Export CSV</button><button class="btn sm dark" id="pdfR">${icon('print')}Export PDF</button>`)}
    <div class="card no-print"><div class="row" style="align-items:flex-end">
      <div class="seg" id="rk">${[['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['annual', 'Annual']].map(([k, l]) => `<button data-k="${k}" class="${rep.kind === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <label class="field">${rep.kind === 'annual' ? 'Any day in the year' : rep.kind === 'monthly' ? 'Any day in the month' : rep.kind === 'weekly' ? 'Any day in the week' : 'Day'}<input type="date" id="ra" value="${rep.anchor || today()}"></label></div></div>
    <div class="kpis">
      ${kpi({ label: 'Income', value: money(s.income), d: false, ic: 'income' })}${kpi({ label: 'Expenses', value: money(s.expenses), d: false, ic: 'expenses' })}
      ${kpi({ label: 'Net profit', value: signedMoney(s.net), d: false, ic: 'profit', valueCls: plCls(s.net), sub: s.savingsRate == null ? '' : `Savings rate ${plainPct(s.savingsRate)}` })}
      ${kpi({ label: 'Savings growth', value: signedMoney(b1.savings - b0.savings), d: false, ic: 'piggy', sub: `${money(b0.savings)} → ${money(b1.savings)}` })}
      ${kpi({ label: 'Investment value change', value: p0.count && p0.missingPrices < p0.count && p1.missingPrices < p1.count ? signedMoney(p1.currentValue - p0.currentValue) : '—', d: false, ic: 'investments', sub: p1.count ? `P/L ${signedMoney(p1.profitLoss)} · ROI ${pct(p1.roiPct)}` : 'No investments' })}
    </div>
    <div class="split">
      <div class="card"><div class="card-head"><h2>Income vs expenses</h2></div>${rows.length ? '<div class="chart"><canvas id="rIE"></canvas></div>' : empty('No transactions', 'Nothing recorded in this period.')}</div>
      <div class="card"><div class="card-head"><h2>Category spending analysis</h2></div>${s.expenseByCategory.length ? barRows(s.expenseByCategory, s.expenses, catColor) : empty('No spending', '')}</div>
    </div>
    <div class="split even">
      <div class="card"><div class="card-head"><h2>Savings growth</h2></div><div class="chart sm"><canvas id="rSav"></canvas></div></div>
      <div class="card"><div class="card-head"><h2>Investment performance</h2><p>${R.to >= today() ? 'Current values' : 'Values recorded on or before ' + date(R.to)}</p></div>
        ${p1.rows.length ? `<div class="stat-list">${p1.rows.map((r) => `<div class="stat"><span>${esc(r.name)}</span><b class="${plCls(r.profitLoss)}">${r.profitLoss == null ? 'No price' : `${signedMoney(r.profitLoss)} (${pct(r.returnPct)})`}</b></div>`).join('')}</div>` : empty('No investments', '')}</div>
    </div>
    <div class="card"><div class="card-head"><h2>Transactions</h2><p>${rows.length} in this period</p></div>${rows.length ? txRows(rows.slice(0, rep.kind === 'annual' ? 100 : 500), { actions: false }) : ''}${annual && rows.length > 100 ? '<p class="note">First 100 shown — export CSV for all.</p>' : ''}</div>`;
  page.querySelector('#rk').onclick = (e) => { const b = e.target.closest('button'); if (b) { rep.kind = b.dataset.k; render(); } };
  page.querySelector('#ra').onchange = (e) => { if (e.target.value) { rep.anchor = e.target.value; render(); } };
  page.querySelector('#pdfR').onclick = () => { toast('Choose “Save as PDF” in the print window'); setTimeout(() => window.print(), 300); };
  page.querySelector('#csvR').onclick = () => {
    const sum = [['Report', R.label], ['From', date(R.from)], ['To', date(R.to)], ['Income', s.income], ['Expenses', s.expenses], ['Net profit', s.net], ['Savings at start', b0.savings], ['Savings at end', b1.savings],
      ['Investments value (end)', p1.currentValue], ['Investments profit/loss', p1.profitLoss], [], ['Category', 'Spent', 'Share %'], ...s.expenseByCategory.map((c) => [c.name, c.amount, s.expenses ? (c.amount / s.expenses * 100).toFixed(1) : '']), [], ['Income category', 'Amount'], ...s.incomeByCategory.map((c) => [c.name, c.amount]), []];
    download(`report-${rep.kind}-${R.from}.csv`, toCSV(sum.map((r) => r.map((v) => typeof v === 'number' ? String(v).replace('.', ',') : v))) + '\r\n' + txCSV(rows)); toast('CSV downloaded');
  };
  if (rows.length) {
    if (annual) chart('rIE', { type: 'bar', data: { labels: series.map((x) => monthShort(x.month)), datasets: [{ label: 'Income', data: series.map((x) => x.income), backgroundColor: C.pos(), borderRadius: 5 }, { label: 'Expenses', data: series.map((x) => x.expense), backgroundColor: C.neg(), borderRadius: 5 }] } });
    else { const days = F.eachDay(R.from, R.to); const bd = new Map(s.byDay.map((x) => [x.date, x]));
      chart('rIE', { type: 'bar', data: { labels: days.map((d) => rep.kind === 'daily' ? date(d) : dateShort(d)), datasets: [{ label: 'Income', data: days.map((d) => (bd.get(d) || {}).income || 0), backgroundColor: C.pos(), borderRadius: 5, maxBarThickness: 26 }, { label: 'Expenses', data: days.map((d) => (bd.get(d) || {}).expense || 0), backgroundColor: C.neg(), borderRadius: 5, maxBarThickness: 26 }] } }); }
  }
  const pts = annual ? F.monthlySeries(V().txs, +R.from.slice(0, 4), 12, 12).map((x) => F.monthRange(+x.month.slice(0, 4), +x.month.slice(5)).to) : F.eachDay(R.from, R.to);
  chart('rSav', { type: 'line', data: { labels: pts.map((d) => annual ? monthShort(d) : dateShort(d)), datasets: [{ label: 'Savings', data: pts.map((d) => F.balances(V().opening, V().txs, V().invTxs, d).savings), borderColor: C.brand(), backgroundColor: C.brand() + '22', fill: true, tension: .3, pointRadius: pts.length > 40 ? 0 : 3 }] }, options: { plugins: { legend: { display: false } } } });
}

// ================= SETTINGS & DATA COLLECTOR =================
function settings(page) {
  const P = state.profile; const exp = state.cats.filter((c) => c.kind === 'expense'), inc = state.cats.filter((c) => c.kind === 'income');
  const legacy = legacyEntries();
  const srcStatus = [['manual', 'Manual entry', 'Add button and transaction form'], ['ai', 'AI assistant', 'Sentences you confirm in the assistant'], ['csv', 'CSV import', 'Any spreadsheet export'], ['bank_statement', 'Bank statement import', 'CSV statements downloaded from your bank'], ['recurring', 'Recurring transactions', 'Rent, salary, subscriptions'], ['bank_api', 'Direct bank connection', 'Not connected — needs an authorised open-banking provider']];
  const mine = ownWs(), shared = state.workspaces.filter((w) => isShared(w.id));
  page.innerHTML = `${head('Settings', 'Profiles, sharing, data sources, categories and account')}
    <div class="card"><div class="card-head"><div><h2>Profiles</h2><p>Keep your personal money and each business separate. You are the admin of these profiles.</p></div><button class="btn primary sm" id="addWs">${icon('plus')}Add profile</button></div>
      <div class="table-wrap"><table class="t"><thead><tr><th>Profile</th><th>Currency</th><th>Partners</th><th class="r">Opening balance</th><th class="r">Opening savings</th><th>Shared with</th><th></th></tr></thead><tbody>
      ${mine.map((w) => { const m = state.members.filter((x) => x.workspace_id === w.id);
        return `<tr><td><span class="dot" style="background:${w.color || C.brand()}"></span><b>${esc(w.name)}</b> <span class="badge">${w.kind === 'personal' ? 'Personal' : 'Business'}</span></td>
        <td class="small"><b>${esc(w.currency || 'EUR')}</b></td><td class="small">${partnersOf(w.id).map((p) => esc(p.name)).join(', ') || '<span class="mute">—</span>'}</td>
        <td class="amt">${money(+w.opening_balance, { currency: w.currency })}</td><td class="amt">${money(+w.opening_savings, { currency: w.currency })}</td>
        <td class="small">${m.length ? m.map((x) => esc(x.email)).join(', ') : '<span class="mute">Only you</span>'}</td>
        <td class="r" style="white-space:nowrap"><button class="btn sm" data-wsedit="${w.id}">${icon('edit')}Rename / edit</button><button class="btn sm" data-wsp="${w.id}">Partners</button><button class="btn sm" data-wsshare="${w.id}">Share</button></td></tr>`; }).join('')}
      </tbody></table></div>
      <p class="note" style="margin:10px 0 0">Opening balance = cash this profile had before you started tracking. Partners you share with get <b>view-only</b> access to that profile only — never to your other profiles.</p></div>
    ${shared.length ? `<div class="card"><div class="card-head"><div><h2>Shared with you</h2><p>View-only profiles another admin gave you access to</p></div></div><div class="stat-list">${shared.map((w) => `<div class="stat"><span><b>${esc(w.name)}</b> <span class="badge">View only</span></span><button class="btn sm" data-open="${w.id}">Open</button></div>`).join('')}</div></div>` : ''}
    <div class="card"><div class="card-head"><div><h2>Financial Data Collector</h2><p>Every way your financial data reaches this dashboard</p></div><div class="row"><button class="btn primary sm" id="imp">${icon('upload')}Import CSV / bank statement</button><button class="btn sm" id="addRec">${icon('repeat')}Add recurring</button></div></div>
      <div class="table-wrap"><table class="t"><thead><tr><th>Source</th><th>Records</th><th>Status</th></tr></thead><tbody>
      ${srcStatus.map(([k, l, d]) => { const n = V().txs.filter((t) => t.source === k || (k === 'csv' && t.source === 'legacy_import')).length; const ds = state.dataSources.find((x) => x.kind === k);
        return `<tr><td><div class="desc">${l}<small>${d}</small></div></td><td class="num">${k === 'bank_api' ? '—' : n}</td><td>${k === 'bank_api' ? '<span class="badge">Not connected</span>' : `<span class="badge ok">Active</span>${ds && ds.last_sync_at ? ` <span class="note">last ${date(ds.last_sync_at)}</span>` : ''}`}</td></tr>`; }).join('')}</tbody></table></div>
      ${V().imports.length ? `<h3 style="margin-top:16px">Import history</h3><div class="stat-list">${V().imports.slice(0, 10).map((b) => `<div class="stat"><span>${esc(b.file_name || 'Import')} · ${date(b.created_at)} · ${b.row_count} rows</span><button class="btn sm ghost" data-undo="${b.id}">Undo import</button></div>`).join('')}</div>` : ''}
      ${legacy.length ? `<div class="card" style="margin-top:14px;background:var(--brand-soft);border-color:transparent;box-shadow:none"><b>${legacy.length} entries found from the previous version of My Money Agent in this browser.</b><div class="row" style="margin-top:8px"><button class="btn primary sm" id="legacy">Import them</button></div></div>` : ''}
      <details class="help" style="margin-top:14px"><summary>Connecting a bank directly</summary><p class="small mute">Direct bank feeds need a licensed open-banking provider (for example GoCardless Bank Account Data, Tink or Salt Edge) and your explicit authorisation at your bank. The database already has a data-sources table ready for it; until one is connected and authorised, this app never claims to see your bank accounts. Meanwhile, download a CSV statement from your bank and import it above.</p></details>
    </div>
    <div class="card"><div class="card-head"><h2>Recurring transactions</h2></div>
      ${V().recurring.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Description</th><th>Frequency</th><th>Next</th><th class="r">Amount</th><th></th></tr></thead><tbody>${V().recurring.map((r) => `<tr><td><div class="desc">${esc(r.description)}<small>${TYPE_LABEL[r.type]} · ${esc(catName(r.category_id) || '—')}${r.active ? '' : ' · ended'}</small></div></td><td>${{ daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', yearly: 'Yearly' }[r.frequency]}</td><td>${date(r.next_date)}</td><td class="amt ${r.type === 'income' ? 'pos' : 'neg'}">${money(+r.amount)}</td><td class="r"><button class="btn ghost sm" data-rec="${r.id}">${icon('edit')}</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="mute" style="margin:0">None yet. Add rent, salary or subscriptions and they are recorded automatically on their dates.</p>'}</div>
    <div class="split even">
      <div class="card"><div class="card-head"><h2>Your account</h2></div><form id="pf" class="grid2">
        <label class="field">Display name<input type="text" name="display_name" maxlength="60" value="${esc(P.display_name || '')}"></label>
        <label class="field">Currency<select name="currency">${CURRENCIES.map(([c, n]) => `<option value="${c}" ${P.currency === c ? 'selected' : ''}>${c} · ${esc(n)}</option>`).join('')}</select></label>
        <label class="field" style="grid-column:1/-1">AI model<select name="ai_model"><option value="claude-haiku-5-5" ${P.ai_model === 'claude-haiku-5-5' ? 'selected' : ''}>Claude Haiku — fastest, lowest cost</option><option value="claude-sonnet-5-5" ${P.ai_model === 'claude-sonnet-5-5' ? 'selected' : ''}>Claude Sonnet — smarter analysis</option></select></label>
        <div class="row" style="grid-column:1/-1;justify-content:space-between"><div class="seg" id="th"><button type="button" data-t="light" class="${document.documentElement.dataset.theme === 'light' ? 'on' : ''}">${icon('sun')} Light</button><button type="button" data-t="dark" class="${document.documentElement.dataset.theme === 'dark' ? 'on' : ''}">${icon('moon')} Dark</button></div><button class="btn primary" type="submit">Save profile</button></div>
      </form></div>
      <div class="card"><div class="card-head"><h2>Account & security</h2></div>
        <div class="stat-list"><div class="stat"><span>Signed in as</span><b>${esc(state.user.email)}${isAdmin() ? ' · Admin' : ''}</b></div><div class="stat"><span>Data protection</span><b>Row-level security: only you</b></div></div>
        <div class="row" style="margin-top:14px"><button class="btn sm" id="pw">Change password</button><button class="btn sm" id="json">${icon('download')}Download all my data</button><button class="btn sm danger" id="wipe">${icon('trash')}Delete all my data</button></div></div>
    </div>
    <div class="split even">
      ${['expense', 'income'].map((kind) => `<div class="card"><div class="card-head"><h2>${kind === 'expense' ? 'Expense' : 'Income'} categories</h2><button class="btn sm" data-addcat="${kind}">${icon('plus')}Add</button></div>
        <div class="stat-list">${(kind === 'expense' ? exp : inc).map((c, i) => `<div class="stat"><span><span class="dot" style="background:${c.color || PALETTE[i % PALETTE.length]}"></span>${esc(c.name)} <span class="note">${V().txs.filter((t) => t.category_id === c.id).length} transactions</span></span><span><button class="btn ghost sm" data-ren="${c.id}">${icon('edit')}</button><button class="btn ghost sm" data-delcat="${c.id}">${icon('trash')}</button></span></div>`).join('')}</div></div>`).join('')}
    </div>
    ${state.sources.length ? `<div class="card"><div class="card-head"><h2>Income sources</h2></div><div class="stat-list">${state.sources.map((s) => `<div class="stat"><span>${esc(s.name)}</span><button class="btn ghost sm" data-delsrc="${s.id}">${icon('trash')}</button></div>`).join('')}</div></div>` : ''}`;
  page.querySelector('#addWs').onclick = () => wsForm();
  page.querySelectorAll('[data-wsedit]').forEach((b) => b.onclick = () => wsForm(state.workspaces.find((w) => w.id === b.dataset.wsedit)));
  page.querySelectorAll('[data-wsshare]').forEach((b) => b.onclick = () => shareDialog(b.dataset.wsshare));
  page.querySelectorAll('[data-wsp]').forEach((b) => b.onclick = () => partnersDialog(b.dataset.wsp));
  page.querySelectorAll('[data-open]').forEach((b) => b.onclick = () => { appUi.switchWs(b.dataset.open); location.hash = 'overview'; });
  page.querySelector('#imp').onclick = () => importDialog();
  page.querySelector('#addRec').onclick = () => recurringForm();
  page.querySelectorAll('[data-rec]').forEach((b) => b.onclick = () => recurringForm(state.recurring.find((r) => r.id === b.dataset.rec)));
  page.querySelectorAll('[data-undo]').forEach((b) => b.onclick = async () => { const bt = V().imports.find((x) => x.id === b.dataset.undo); if (await confirmDialog('Undo this import?', `Deletes the ${bt.row_count} transactions from ${bt.file_name || 'this import'}.`)) undoImport(bt.id).then(() => toast('Import undone')).catch(toastError); });
  const lb = page.querySelector('#legacy'); if (lb) lb.onclick = (e) => busy(e.currentTarget, () => importLegacy(legacy)).catch(() => {});
  page.querySelector('#th').onclick = (e) => { const b = e.target.closest('button'); if (b) setTheme(b.dataset.t); };
  page.querySelector('#pf').onsubmit = (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.target).entries());
    busy(e.target.querySelector('[type=submit]'), async () => { await updateProfile({ display_name: v.display_name || null, currency: v.currency, ai_model: v.ai_model }); toast('Saved'); }).catch(() => {}); };
  page.querySelectorAll('[data-addcat]').forEach((b) => b.onclick = () => textPrompt('New category', 'Name', '', (n) => addCategory(n, b.dataset.addcat).then(() => toast('Category added'))));
  page.querySelectorAll('[data-ren]').forEach((b) => b.onclick = () => { const c = state.catMap.get(b.dataset.ren); textPrompt('Rename category', 'Name', c.name, (n) => renameCategory(c.id, n).then(() => toast('Renamed'))); });
  page.querySelectorAll('[data-delcat]').forEach((b) => b.onclick = async () => { const c = state.catMap.get(b.dataset.delcat); const n = V().txs.filter((t) => t.category_id === c.id).length;
    if (await confirmDialog(`Delete “${c.name}”?`, n ? `${n} transactions will keep their amounts but become uncategorised. Budgets for it are removed.` : 'It has no transactions.')) deleteCategory(c.id).then(() => toast('Category deleted')).catch(toastError); });
  page.querySelectorAll('[data-delsrc]').forEach((b) => b.onclick = async () => { if (await confirmDialog('Delete income source?', 'Transactions keep their amounts.')) deleteSource(b.dataset.delsrc).catch(toastError); });
  page.querySelector('#pw').onclick = () => textPrompt('Change password', 'New password (min 8 characters)', '', async (p) => { if (p.length < 8) throw new Error('At least 8 characters.'); await updatePassword(p); toast('Password changed'); }, 'password');
  page.querySelector('#json').onclick = () => { const { user, catMap, srcMap, loaded, ...data } = state; download(`my-money-agent-${today()}.json`, JSON.stringify({ exported_at: new Date().toISOString(), ...data }, null, 1), 'application/json'); toast('Downloaded'); };
  page.querySelector('#wipe').onclick = async () => { if (await confirmDialog('Delete ALL your financial data?', 'Every transaction, investment, budget, goal and recurring item is permanently deleted. Download your data first if you may need it. This cannot be undone.', 'Delete everything')) busy(null, deleteAllMyData).then(() => toast('All data deleted')).catch(() => {}); };
}
function wsForm(w = null) {
  modal({ title: w ? 'Edit profile' : 'New profile', body: `<form id="wf" class="grid2">
      <label class="field" style="grid-column:1/-1">Name<input type="text" name="name" maxlength="60" value="${esc(w?.name || '')}" placeholder="e.g. Online store, Restaurant…" required></label>
      <label class="field">Currency<select name="currency">${CURRENCIES.map(([c, n]) => `<option value="${c}" ${(w?.currency || displayCurrency()) === c ? 'selected' : ''}>${c} · ${esc(n)}</option>`).join('')}</select></label>
      <label class="field">Type<select name="kind"><option value="business" ${w?.kind !== 'personal' ? 'selected' : ''}>Business</option><option value="personal" ${w?.kind === 'personal' ? 'selected' : ''}>Personal</option></select></label>
      <label class="field">Opening balance (${(w ? currencySymbol(wsCurrency(w.id)) : 'profile currency')})<input type="number" name="opening_balance" step="0.01" value="${w ? +w.opening_balance : 0}"></label>
      <label class="field">Opening savings (${(w ? currencySymbol(wsCurrency(w.id)) : 'profile currency')})<input type="number" name="opening_savings" step="0.01" min="0" value="${w ? +w.opening_savings : 0}"></label>
      <label style="grid-column:1/-1;display:flex;gap:10px;align-items:center;cursor:pointer"><input type="checkbox" name="in_total" ${w?.in_total === false ? '' : 'checked'} style="width:18px;height:18px;margin:0"><span>Count this profile in the “All my profiles” total<br><span class="note">Switch off if it repeats money already in another profile, so it isn't counted twice.</span></span></label></form>`,
    foot: `${w ? `<button class="btn danger left" id="dw">${icon('trash')}Delete profile</button>` : ''}<button class="btn" data-close>Cancel</button><button class="btn primary" id="sw">Save</button>`,
    onMount: (ov, close) => {
      ov.querySelector('#sw').onclick = (e) => busy(e.currentTarget, async () => { const v = Object.fromEntries(new FormData(ov.querySelector('#wf')).entries());
        if (!isFinite(+v.opening_balance) || !isFinite(+v.opening_savings)) throw new Error('Opening amounts must be numbers.');
        const patch = { name: v.name, kind: v.kind, currency: v.currency, opening_balance: +v.opening_balance || 0, opening_savings: +v.opening_savings || 0, in_total: !!v.in_total };
        if (w) await updateWorkspace(w.id, patch); else { const n = await addWorkspace(v.name, v.kind); await updateWorkspace(n.id, { currency: patch.currency, opening_balance: patch.opening_balance, opening_savings: patch.opening_savings, in_total: patch.in_total }); }
        close(); toast(w ? 'Profile updated' : 'Profile added'); }).catch(() => {});
      if (w) ov.querySelector('#dw').onclick = async () => { close(); const d = V(w.id);
        if (await confirmDialog(`Delete “${w.name}”?`, `This permanently deletes the profile and everything in it: ${d.txs.length} transactions, ${d.invs.length} investments, budgets, goals and recurring items. Partners lose access. This cannot be undone.`, 'Delete profile')) {
          try { await deleteWorkspace(w.id); toast('Profile deleted'); } catch (e) { toastError(e); } } };
    } });
}
function partnersDialog(wsId) {
  const w = state.workspaces.find((x) => x.id === wsId); if (!w) return;
  const draw = (ov) => { const list = partnersOf(wsId);
    ov.querySelector('#plist').innerHTML = list.length ? list.map((p) => { const n = state.txs.filter((t) => t.partner_id === p.id).length;
      return `<div class="stat"><span><b>${esc(p.name)}</b> <span class="note">${n} expense${n === 1 ? '' : 's'}</span></span><span><button class="btn ghost sm" data-ren="${p.id}">${icon('edit')}</button><button class="btn ghost sm" data-del="${p.id}">${icon('trash')}</button></span></div>`; }).join('') : '<p class="mute" style="margin:0">No partners yet.</p>';
    ov.querySelectorAll('[data-ren]').forEach((b) => b.onclick = () => { const p = state.partners.find((x) => x.id === b.dataset.ren); textPrompt('Rename partner', 'Name', p.name, async (n) => { await renamePartner(p.id, n); draw(ov); toast('Renamed'); }); });
    ov.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => { const p = state.partners.find((x) => x.id === b.dataset.del);
      if (await confirmDialog(`Remove ${p.name}?`, 'Their expenses stay in the business total; they just won\'t be on a partner\'s name any more.', 'Remove')) { try { await deletePartner(p.id); draw(ov); toast('Partner removed'); } catch (e) { toastError(e); } } }); };
  modal({ title: `Partners — ${w.name}`, body: `<p class="small mute" style="margin:0">Partners appear as buttons when you add an expense in this profile, so you can put the expense on their name. All expenses still count in the business total.</p>
      <form id="pf2" class="row" style="align-items:flex-end"><label class="field" style="flex:1">Partner name<input type="text" name="name" maxlength="60" placeholder="e.g. Ali" required></label><button class="btn primary" type="submit">Add</button></form>
      <div class="stat-list" id="plist"></div>`, foot: '<button class="btn" data-close>Done</button>',
    onMount: (ov) => { draw(ov); const f = ov.querySelector('#pf2'); f.onsubmit = (e) => { e.preventDefault(); busy(f.querySelector('button'), () => addPartner(wsId, f.name.value)).then(() => { f.name.value = ''; f.name.focus(); draw(ov); toast('Partner added'); }).catch(() => {}); }; } });
}
function shareDialog(wsId) {
  const w = state.workspaces.find((x) => x.id === wsId); if (!w) return;
  const draw = (ov) => { const m = state.members.filter((x) => x.workspace_id === wsId);
    ov.querySelector('#mlist').innerHTML = m.length ? m.map((x) => `<div class="stat"><span>${esc(x.email)} <span class="badge">View only</span></span><button class="btn ghost sm" data-rm="${x.id}">Remove</button></div>`).join('') : '<p class="mute" style="margin:0">Not shared with anyone yet.</p>';
    ov.querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => busy(b, () => removeMember(b.dataset.rm)).then(() => { draw(ov); toast('Access removed'); }).catch(() => {})); };
  modal({ title: `Share “${w.name}”`, body: `
      <p class="small mute" style="margin:0">Partners get <b>view-only</b> access to this profile: its transactions, reports, budgets and investments. They cannot add, change or delete anything, and they never see your other profiles.</p>
      <form id="mf" class="row" style="align-items:flex-end"><label class="field" style="flex:1">Partner's email<input type="email" name="email" placeholder="partner@example.com" required></label><button class="btn primary" type="submit">Give access</button></form>
      <div class="stat-list" id="mlist"></div>
      <p class="note" style="margin:0">Next, tell your partner to open <b>mymoneyagent.live</b>, choose “Create an account” with this same email, and confirm it. The profile then appears in their profile switcher.</p>`,
    foot: '<button class="btn" data-close>Done</button>',
    onMount: (ov) => { draw(ov); const f = ov.querySelector('#mf');
      f.onsubmit = (e) => { e.preventDefault(); busy(f.querySelector('button'), () => addMember(wsId, f.email.value)).then(() => { f.email.value = ''; draw(ov); toast('Access given'); }).catch(() => {}); }; } });
}
function textPrompt(title, label, value, onSave, type = 'text') {
  modal({ title, body: `<label class="field">${esc(label)}<input type="${type}" id="tp" maxlength="80" value="${esc(value)}"></label>`, foot: '<button class="btn" data-close>Cancel</button><button class="btn primary" id="ok">Save</button>',
    onMount: (ov, close) => { const go = (e) => busy(ov.querySelector('#ok'), async () => { await onSave(ov.querySelector('#tp').value); close(); }).catch(() => {}); ov.querySelector('#ok').onclick = go; ov.querySelector('#tp').onkeydown = (e) => { if (e.key === 'Enter') go(); }; } });
}
function recurringForm(r = null) {
  modal({ title: r ? 'Edit recurring transaction' : 'New recurring transaction', body: `<form id="rf" class="grid2">
    ${wsSelect(r?.workspace_id)}<label class="field">Description<input type="text" name="description" maxlength="200" value="${esc(r?.description || '')}" placeholder="e.g. Rent, Salary, Netflix"></label>
    <label class="field">Type<select name="type">${Object.entries(TYPE_LABEL).map(([k, l]) => `<option value="${k}" ${r?.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="field">Amount (${currencySymbol(wsCurrency(r?.workspace_id || writeWs()))})<input type="number" name="amount" min="0.01" step="0.01" value="${r?.amount ?? ''}"></label>
    <label class="field">Category<select name="category_id"><option value="">—</option>${state.cats.map((c) => `<option value="${c.id}" ${r?.category_id === c.id ? 'selected' : ''}>${esc(c.name)}${c.kind === 'income' ? ' (income)' : ''}</option>`).join('')}</select></label>
    <label class="field">Payment method<input type="text" name="payment_method" list="pmL" value="${esc(r?.payment_method || '')}"><datalist id="pmL">${PAYMENT_METHODS.map((p) => `<option value="${p}">`).join('')}</datalist></label>
    <label class="field">Frequency<select name="frequency">${[['monthly', 'Monthly'], ['weekly', 'Weekly'], ['daily', 'Daily'], ['yearly', 'Yearly']].map(([k, l]) => `<option value="${k}" ${r?.frequency === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="field">Next date<input type="date" name="next_date" value="${r?.next_date || today()}"></label>
    <label class="field">End date (optional)<input type="date" name="end_date" value="${r?.end_date || ''}"></label>
    <p class="note" style="grid-column:1/-1;margin:0">Each occurrence is recorded automatically when its date arrives (checked every time you open the app). Past dates are filled in immediately.</p></form>`,
    foot: `${r ? `<button class="btn danger left" id="dr">${icon('trash')}Delete</button>` : ''}<button class="btn" data-close>Cancel</button><button class="btn primary" id="sr">Save</button>`,
    onMount: (ov, close) => { ov.querySelector('#sr').onclick = (e) => busy(e.currentTarget, async () => { const v = Object.fromEntries(new FormData(ov.querySelector('#rf')).entries());
        const cat = state.catMap.get(v.category_id); if (cat && ((v.type === 'income') !== (cat.kind === 'income'))) throw new Error('Pick a category that matches the type.');
        if (!['income', 'expense'].includes(v.type)) v.category_id = '';
        await saveRecurring({ ...v, id: r?.id }); close(); toast('Recurring transaction saved'); }).catch(() => {});
      if (r) ov.querySelector('#dr').onclick = async () => { close(); if (await confirmDialog('Delete recurring transaction?', 'Transactions already recorded stay.')) deleteRecurring(r.id).catch(toastError); }; } });
}

// ---------- CSV / bank statement import ----------
function importDialog() {
  modal({ title: 'Import CSV or bank statement', wide: true, body: `
    <p class="small mute" style="margin:0">Download a CSV of your transactions from your bank's website or app (or any spreadsheet), then choose it here. Nothing is saved until you click Import.</p>
    <div class="row"><div id="iws">${wsSelect()}</div><label class="field">Source<select id="ik"><option value="bank_statement">Bank statement</option><option value="csv">Other CSV / spreadsheet</option></select></label><label class="field" style="flex:1">File<input type="file" id="ifile" accept=".csv,text/csv,.txt"></label></div>
    <div id="imap"></div>`, foot: '<button class="btn" data-close>Cancel</button><button class="btn primary" id="go" disabled>Import</button>',
  onMount: (ov, close) => {
    let parsed = null, fileName = '';
    const guess = (hdr, re) => hdr.findIndex((h) => re.test(h));
    ov.querySelector('#ifile').onchange = async (e) => {
      const file = e.target.files[0]; if (!file) return; if (file.size > 5e6) { toast('File is larger than 5 MB', { error: true }); return; }
      fileName = file.name; parsed = F.parseCSV(await file.text());
      if (!parsed.rows.length) { ov.querySelector('#imap').innerHTML = '<div class="err-box">No rows found in this file.</div>'; return; }
      const h = parsed.header.map((x) => x.toLowerCase());
      const m = { date: guess(h, /date|data|giorno|valuta/), desc: guess(h, /desc|causale|details|payee|beneficiar|merchant|nome|name|memo|operazione/), amount: guess(h, /^amount$|importo$|^importo|amount|betrag|valore/),
        debit: guess(h, /debit|uscite|addebit|dare|out/), credit: guess(h, /credit|entrate|accredit|avere|in$/), type: guess(h, /^type$|tipo/), cat: guess(h, /categ/), pay: guess(h, /method|metodo|pagamento/), notes: guess(h, /note/) };
      const opt = (sel) => `<option value="-1">— none —</option>` + parsed.header.map((x, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${esc(x || 'Column ' + (i + 1))}</option>`).join('');
      ov.querySelector('#imap').innerHTML = `<div class="grid3">
        <label class="field">Date column<select data-m="date">${opt(m.date)}</select></label><label class="field">Description column<select data-m="desc">${opt(m.desc)}</select></label>
        <label class="field">Amount column (+ income / − expense)<select data-m="amount">${opt(m.debit >= 0 && m.credit >= 0 ? -1 : m.amount)}</select></label>
        <label class="field">…or Debit / out column<select data-m="debit">${opt(m.amount >= 0 && !(m.debit >= 0 && m.credit >= 0) ? -1 : m.debit)}</select></label><label class="field">…and Credit / in column<select data-m="credit">${opt(m.amount >= 0 && !(m.debit >= 0 && m.credit >= 0) ? -1 : m.credit)}</select></label>
        <label class="field">Category column (optional)<select data-m="cat">${opt(m.cat)}</select></label><label class="field">Payment method (optional)<select data-m="pay">${opt(m.pay)}</select></label><label class="field">Notes (optional)<select data-m="notes">${opt(m.notes)}</select></label>
        <label class="field">Positive amounts are<select id="sign"><option value="income">Income (bank style)</option><option value="expense">Expenses (spending list)</option></select></label></div>
        <h3>Preview</h3><div id="prev"></div>`;
      const upd = () => preview(); ov.querySelectorAll('#imap select').forEach((s) => s.onchange = upd); upd();
    };
    const mapping = () => { const m = {}; ov.querySelectorAll('[data-m]').forEach((s) => m[s.dataset.m] = +s.value); return m; };
    function convert() {
      const m = mapping(), signIncome = ov.querySelector('#sign').value === 'income'; const out = [], bad = []; const seen = new Map();
      parsed.rows.forEach((r, i) => {
        const d = F.parseDate(r[m.date]); let amt = null, type = null;
        if (m.amount >= 0) { amt = F.parseAmount(r[m.amount]); if (amt != null) type = (amt >= 0) === signIncome ? 'income' : 'expense'; }
        else if (m.debit >= 0 || m.credit >= 0) { const db = m.debit >= 0 ? F.parseAmount(r[m.debit]) : null, cr = m.credit >= 0 ? F.parseAmount(r[m.credit]) : null;
          if (cr) { amt = cr; type = 'income'; } else if (db) { amt = db; type = 'expense'; } }
        if (m.type >= 0 && r[m.type]) { const tv = r[m.type].toLowerCase(); if (/inc|entrat|credit|accred/.test(tv)) type = 'income'; else if (/exp|usc|debit|addeb/.test(tv)) type = 'expense'; }
        const desc = (m.desc >= 0 ? r[m.desc] : '').trim() || 'Imported transaction';
        if (!d || amt == null || amt === 0 || !type) { bad.push(i + 2); return; }
        const cat = m.cat >= 0 ? findCategory(r[m.cat], type) : null; const fallback = findCategory(type === 'income' ? 'Other income' : 'Other expenses', type);
        const key = `${F.dayKey(d)}|${Math.abs(amt).toFixed(2)}|${desc.toLowerCase()}`; const n = (seen.get(key) || 0) + 1; seen.set(key, n);
        out.push({ occurred_at: d, amount: Math.abs(amt), type, description: desc.slice(0, 200), category_id: (cat || fallback || {}).id || null, payment_method: m.pay >= 0 ? (r[m.pay] || '').slice(0, 40) || null : null, notes: m.notes >= 0 ? (r[m.notes] || '').slice(0, 1000) || null : null, external_id: `imp:${key}#${n}` });
      });
      return { out, bad };
    }
    function preview() {
      const { out, bad } = convert(); const go = ov.querySelector('#go'); go.disabled = !out.length;
      go.textContent = out.length ? `Import ${out.length} transaction${out.length > 1 ? 's' : ''}` : 'Import';
      ov.querySelector('#prev').innerHTML = (out.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Date</th><th>Description</th><th>Category</th><th class="r">Amount</th></tr></thead><tbody>${out.slice(0, 6).map((t) => `<tr><td>${date(t.occurred_at)}</td><td>${esc(t.description)}</td><td>${esc(catName(t.category_id))}</td><td class="amt ${t.type === 'income' ? 'pos' : 'neg'}">${t.type === 'income' ? '+' : '−'}${money(t.amount)}</td></tr>`).join('')}</tbody></table></div>` : '')
        + `<p class="note">${out.length} rows ready${bad.length ? ` · ${bad.length} rows skipped (no valid date or amount — lines ${bad.slice(0, 8).join(', ')}${bad.length > 8 ? '…' : ''})` : ''}. Rows already imported before are skipped automatically.</p>`;
    }
    ov.querySelector('#go').onclick = (e) => busy(e.currentTarget, async () => {
      const { out } = convert(); if (!out.length) throw new Error('Nothing to import.');
      const kind = ov.querySelector('#ik').value; const wsId = ov.querySelector('#iws select').value; const batch = await createImport(kind, fileName, out.length, wsId);
      const before = V().txs.length;
      await addTransactions(out.map((t) => ({ ...t, source: kind, import_batch_id: batch.id, workspace_id: wsId })));
      await finishImport(); close(); toast(`Imported ${V().txs.length - before} new transactions`);
    }).catch(() => {});
  } });
}

// ---------- previous version (browser-only) data ----------
function legacyEntries() { try { const j = JSON.parse(localStorage.getItem('money-agent-v1') || '{}'); return Array.isArray(j.entries) ? j.entries : []; } catch (e) { return []; } }
async function importLegacy(entries) {
  const pw = writeWs(); const batch = await createImport('legacy_import', 'Previous version (this browser)', entries.length, pw);
  const rows = entries.map((e) => { const type = e.type === 'income' ? 'income' : 'expense'; const cat = findCategory(e.category, type) || findCategory(type === 'income' ? 'Other income' : 'Other expenses', type);
    return { occurred_at: new Date((e.date || today()) + 'T12:00'), amount: Math.abs(+e.amount), type, description: (e.note || e.category || 'Imported').slice(0, 200), category_id: cat ? cat.id : null, notes: e.category && cat && cat.name !== e.category ? `Original category: ${e.category}` : null, source: 'legacy_import', external_id: `legacy:${e.id}`, import_batch_id: batch.id, workspace_id: pw }; })
    .filter((r) => r.amount > 0);
  await addTransactions(rows); await finishImport(); toast(`Imported ${rows.length} entries from the previous version`);
}

export const VIEWS = { overview, transactions, income, expenses, investments, budgets, assistant, reports, settings };
