// App shell: authentication, sidebar navigation, routing, shared transaction form.
import { onAlert, setViewCurrency, addProof, removeProof, proofUrl, PROOF_TYPES } from './store.js';
import { V, ownWs, isShared, readOnly, wsName, setWs, writeWs, findCategory, partnersOf, partnerName, addPartner, wsCurrency, displayCurrency, updateWorkspace, refreshRates } from './store.js';
import { setCurrency } from './fmt.js';
import { ADMIN_EMAILS } from './config.js';
import { updateProfile } from './store.js';
import { sb, state, onChange, loadAll, signIn, signUp, sendReset, updatePassword, signOut, insertTransactions, updateTransaction, deleteTransaction, restoreTransaction, addSource } from './store.js';
import { icon, toast, toastError, modal, busy, destroyCharts, confirmDialog } from './ui.js';
import { esc, money, date, time, TYPE_LABEL, PAYMENT_METHODS, currencySymbol, CURRENCIES, getCurrency } from './fmt.js';
import { dayKey, parseAmount } from './finance.js';
import { rate } from './fx.js';
/** Amounts are typed in the currency shown at the top. Convert to the profile's own currency (today's rate). */
export function toProfileAmount(amount, wsId) {
  const from = displayCurrency(), to = wsCurrency(wsId); amount = Number(amount);
  if (from === to) return { amount, note: null, from };
  const k = rate(from, to);
  if (k == null) throw new Error(`No exchange rate for ${from} → ${to} right now. Set "Show in" to ${to} to type the amount in ${to}.`);
  return { amount: Math.round(amount * k * 100) / 100, from, note: `Entered as ${money(amount, { currency: from })} (1 ${from} = ${new Intl.NumberFormat('it-IT', { maximumFractionDigits: 4 }).format(k)} ${to})` };
}
import { VIEWS } from './views.js';

export const ui = { month: dayKey(new Date()).slice(0, 7), route: 'overview', switchWs: (id) => { setWs(id); syncWsSelect(); } };
export const isAdmin = () => !!state.user && ADMIN_EMAILS.includes(String(state.user.email).toLowerCase());
const NAV = [
  ['overview', 'Overview'], ['transactions', 'Transactions'], ['income', 'Income'], ['expenses', 'Expenses'],
  ['investments', 'Investments'], ['budgets', 'Budgets'], ['assistant', 'AI Financial Assistant'], ['reports', 'Reports'], ['settings', 'Settings'],
];
const root = document.getElementById('root');

// ---------------- theme ----------------
export function setTheme(t) { document.documentElement.dataset.theme = t; try { localStorage.setItem('mma-theme', t); } catch (e) {} if (state.loaded) render(); }
const theme = () => document.documentElement.dataset.theme;

// ---------------- auth screen ----------------
function authScreen(mode = 'signin', notice = '') {
  destroyCharts();
  const titles = { signin: 'Sign in', signup: 'Create your account', reset: 'Reset your password', newpass: 'Choose a new password' };
  root.innerHTML = `<div class="auth">
    <section class="auth-art"><div class="logo" style="padding:0;color:inherit"><i style="background:var(--brand-ink);color:var(--brand)">${icon('wallet')}</i>My Money Agent</div>
      <h1>Every euro you earn, spend, save and invest — in one private place.</h1>
      <ul><li>Income, expenses and savings calculated from your real records</li><li>Investment tracker with profit/loss and ROI</li><li>Budgets with warnings before you overspend</li><li>An AI assistant that answers from your data only</li><li>Private: only you can see your data</li></ul>
      <p class="small" style="margin:0;opacity:.8">Your data is stored in your own protected database account. Nobody else — not even other users of this app — can read it.</p>
    </section>
    <section class="auth-form"><form id="af" novalidate>
      <h1 style="font-size:26px">${titles[mode]}</h1>
      ${notice ? `<div class="${/error|wrong|invalid/i.test(notice) ? 'err-box' : 'note'}" style="${/error|wrong|invalid/i.test(notice) ? '' : 'background:var(--brand-soft);color:var(--ink);padding:10px 12px;border-radius:10px'}">${esc(notice)}</div>` : ''}
      ${mode !== 'newpass' ? `<label class="field">Email<input type="email" name="email" autocomplete="email" required></label>` : ''}
      ${mode !== 'reset' ? `<label class="field">Password<input type="password" name="password" autocomplete="${mode === 'signin' ? 'current-password' : 'new-password'}" minlength="8" required></label>` : ''}
      ${mode === 'signup' || mode === 'newpass' ? '<p class="note" style="margin:-6px 0 0">At least 8 characters.</p>' : ''}
      <button class="btn primary" type="submit" style="min-height:46px">${mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : mode === 'reset' ? 'Send reset link' : 'Save password'}</button>
      <div class="row small" style="justify-content:space-between">
        ${mode === 'signin' ? `<a href="#" data-m="signup">Create an account</a><a href="#" data-m="reset">Forgot password?</a>` : mode !== 'newpass' ? `<a href="#" data-m="signin">Back to sign in</a>` : ''}
      </div>
    </form></section></div>`;
  root.querySelectorAll('[data-m]').forEach((a) => a.onclick = (e) => { e.preventDefault(); authScreen(a.dataset.m); });
  const f = root.querySelector('#af');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const email = f.email?.value.trim(), pw = f.password?.value;
    if (f.email && !/^\S+@\S+\.\S+$/.test(email)) return authScreen(mode, 'Error: enter a valid email address.');
    if (f.password && mode !== 'signin' && pw.length < 8) return authScreen(mode, 'Error: the password must be at least 8 characters.');
    const btn = f.querySelector('button[type=submit]');
    try {
      await busy(btn, async () => {
        if (mode === 'signin') { await signIn(email, pw); await start(); }
        else if (mode === 'signup') { const r = await signUp(email, pw); if (r.session) await start(); else authScreen('signin', 'Check your inbox and click the confirmation link, then sign in here.'); }
        else if (mode === 'reset') { await sendReset(email); authScreen('signin', 'If that email has an account, a reset link is on its way.'); }
        else { await updatePassword(pw); toast('Password updated'); await start(); }
      });
    } catch (err) { authScreen(mode, 'Error: ' + (/Invalid login/i.test(err.message) ? 'wrong email or password.' : err.message)); }
  };
}

// ---------------- shell ----------------
function shell() {
  root.innerHTML = `<div class="app">
    <aside class="side" id="side" aria-label="Main navigation">
      <div class="logo"><i>${icon('wallet')}</i>My Money Agent</div>
      <nav class="nav">${NAV.filter(([k]) => k !== 'assistant' || isAdmin()).map(([k, l]) => `<a href="#${k}" data-r="${k}">${icon(k)}<span>${l}</span></a>`).join('')}</nav>
      <div class="side-foot"><span id="who" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap"></span>
        <button class="btn sm" id="out">${icon('logout')}Sign out</button></div>
    </aside>
    <div class="main">
      <header class="top no-print">
        <button class="icon-btn menu-btn" id="menu" aria-label="Open menu">${icon('menu')}</button>
        <label class="field" style="display:flex;align-items:center;gap:8px"><span class="small hide-sm">Profile</span><select id="wsSel" style="min-height:38px;width:auto;max-width:220px;font-weight:600"></select></label>
        <div class="grow"></div>
        <label class="field" style="display:flex;align-items:center;gap:8px" title="Currency"><span class="small hide-sm" id="curLbl">Currency</span><select id="curSel" style="min-height:38px;width:auto;max-width:120px;font-weight:600" aria-label="Currency"></select></label>
        <div class="field" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap" id="monthWrap"><select id="perMode" style="min-height:38px;width:auto;font-weight:600" aria-label="Pick months or exact dates"><option value="m">Months</option><option value="d">Dates</option></select>
          <span id="pmM" style="display:flex;align-items:center;gap:6px"><input type="month" id="month" style="min-height:38px;width:auto" aria-label="From month"><span class="small">to</span><input type="month" id="monthTo" style="min-height:38px;width:auto" aria-label="To month"></span>
          <span id="pmD" style="display:none;align-items:center;gap:6px"><input type="date" id="dFrom" style="min-height:38px;width:auto" aria-label="From date"><span class="small">to</span><input type="date" id="dTo" style="min-height:38px;width:auto" aria-label="To date"></span></div>
        <button class="icon-btn" id="theme" aria-label="Switch light/dark mode">${icon(theme() === 'dark' ? 'sun' : 'moon')}</button>
        <button class="btn primary no-ro" id="addTx">${icon('plus')}<span>Add</span></button>
      </header>
      <main class="page" id="page"></main>
    </div></div>`;
  root.querySelector('#who').textContent = state.user.email;
  root.querySelector('#out').onclick = async () => { await signOut(); state.loaded = false; authScreen('signin', 'You are signed out.'); };
  root.querySelector('#theme').onclick = () => { setTheme(theme() === 'dark' ? 'light' : 'dark'); root.querySelector('#theme').innerHTML = icon(theme() === 'dark' ? 'sun' : 'moon'); };
  root.querySelector('#addTx').onclick = () => txForm();
  root.querySelector('#menu').onclick = () => root.querySelector('#side').classList.toggle('open');
  root.querySelector('#side').addEventListener('click', (e) => { if (e.target.closest('a')) root.querySelector('#side').classList.remove('open'); });
  syncWsSelect(); root.querySelector('#wsSel').onchange = (e) => ui.switchWs(e.target.value);
  const cur = root.querySelector('#curSel');
  cur.innerHTML = CURRENCIES.map(([c, n]) => `<option value="${c}" title="${esc(n)}">${c} ${esc(currencySymbol(c)) !== c ? '· ' + esc(currencySymbol(c)) : ''}</option>`).join('');
  cur.value = getCurrency();
  cur.onchange = async () => { const c = cur.value; try {
      if (state.ws === 'all') { await updateProfile({ currency: c }); toast(`All profiles shown in ${c}, converted at today's exchange rate.`); }
      else { setViewCurrency(state.ws, c); toast(c === wsCurrency(state.ws) ? `${wsName(state.ws)} shown in its own currency (${c}).` : `${wsName(state.ws)} shown in ${c} at today's exchange rate. It still records in ${wsCurrency(state.ws)}.`); }
    } catch (e) { toastError(e); cur.value = getCurrency(); } };
  setInterval(() => refreshRates().catch(() => {}), 10 * 60 * 1000);
  const m = root.querySelector('#month'), mt = root.querySelector('#monthTo'); m.value = ui.month; mt.value = ui.monthTo || ui.month;
  const setRange = () => { const ok = (v) => /^\d{4}-\d{2}$/.test(v); if (!ok(m.value)) return; let a = m.value, b = ok(mt.value) ? mt.value : a; if (b < a) [a, b] = [b, a];
    m.value = a; mt.value = b; ui.month = a; ui.monthTo = b === a ? null : b; render(); };
  // iPhone/Android pickers may only send "input" while the wheel moves: react to both, once the value settles.
  // Compare with what the page is really showing (not the box's previous value), so no pick is ever ignored.
  const live = (el, fn, applied) => { let t; const go = () => { clearTimeout(t); t = setTimeout(() => { if (el.value && el.value !== applied()) fn(); }, 300); }; el.addEventListener('input', go); el.addEventListener('change', go); el.addEventListener('blur', go); };
  live(m, setRange, () => ui.month); /* each box keeps its own month */ live(mt, setRange, () => ui.monthTo || ui.month);
  // exact dates
  const pm = root.querySelector('#perMode'), df = root.querySelector('#dFrom'), dt = root.querySelector('#dTo');
  const showMode = () => { const d = !!ui.dateFrom; pm.value = d ? 'd' : 'm'; root.querySelector('#pmM').style.display = d ? 'none' : 'flex'; root.querySelector('#pmD').style.display = d ? 'flex' : 'none'; if (d) { df.value = ui.dateFrom; dt.value = ui.dateTo; } };
  pm.onchange = () => {
    if (pm.value === 'd') { const end = ui.monthTo || ui.month, [ey, em] = end.split('-').map(Number), last = dayKey(new Date(ey, em, 0)), td = dayKey(new Date());
      ui.dateFrom = `${ui.month}-01`; ui.dateTo = last > td ? td : last; if (ui.dateTo < ui.dateFrom) ui.dateTo = ui.dateFrom; }
    else { ui.dateFrom = ui.dateTo = null; }
    showMode(); render(); };
  const setDates = () => { const ok = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v); if (!ok(df.value)) return; let a = df.value, b = ok(dt.value) ? dt.value : a; if (b < a) [a, b] = [b, a];
    df.value = a; dt.value = b; ui.dateFrom = a; ui.dateTo = b; render(); };
  live(df, setDates, () => ui.dateFrom); live(dt, setDates, () => ui.dateTo); showMode();
}

function syncWsSelect() {
  const sel = document.getElementById('wsSel'); if (!sel) return;
  const own = ownWs(), shared = state.workspaces.filter((w) => isShared(w.id));
  sel.innerHTML = `<option value="all">All my profiles</option>${own.map((w) => `<option value="${w.id}">${esc(w.name)}</option>`).join('')}`
    + (shared.length ? `<optgroup label="Shared with me (view only)">${shared.map((w) => `<option value="${w.id}">${esc(w.name)}</option>`).join('')}</optgroup>` : '');
  sel.value = state.ws;
}
export function render() {
  if (!state.loaded || !document.getElementById('page')) return;
  setCurrency(displayCurrency());
  { const g = (id) => document.getElementById(id); const mm = g('month'); // keep the period boxes equal to what the page shows
    if (mm && document.activeElement !== mm && document.activeElement !== g('monthTo')) { mm.value = ui.month; g('monthTo').value = ui.monthTo || ui.month; }
    if (ui.dateFrom && g('dFrom') && document.activeElement !== g('dFrom') && document.activeElement !== g('dTo')) { g('dFrom').value = ui.dateFrom; g('dTo').value = ui.dateTo; } }
  let r = VIEWS[ui.route] ? ui.route : 'overview';
  if (r === 'assistant' && !isAdmin()) r = 'overview';
  document.body.classList.toggle('ro', readOnly());
  syncWsSelect(); { const cs = document.getElementById("curSel"); if (cs) { cs.value = getCurrency(); cs.disabled = false; cs.title = "Show amounts in this currency, converted at today's rate"; } const cl = document.getElementById('curLbl'); if (cl) cl.textContent = 'Show in'; }
  document.querySelectorAll('.nav a').forEach((a) => a.classList.toggle('on', a.dataset.r === r));
  document.getElementById('monthWrap').hidden = !['overview', 'transactions', 'income', 'expenses', 'budgets'].includes(r);
  document.title = `${NAV.find((n) => n[0] === r)[1]} · My Money Agent`;
  destroyCharts();
  const page = document.getElementById('page');
  const keepScroll = page.dataset.route === r ? window.scrollY : 0;
  page.dataset.route = r;
  try { VIEWS[r](page, ui); } catch (e) { console.error(e); page.innerHTML = `<div class="card err-box">Something went wrong showing this page: ${esc(e.message)}</div>`; }
  if (keepScroll) window.scrollTo(0, keepScroll);
}
function route() { ui.route = (location.hash.slice(1) || 'overview').split('?')[0]; render(); window.scrollTo(0, 0); }

// ---------------- transaction form (shared) ----------------
// Keywords → category, used when you don't pick one. Your own history always wins over these.
const CAT_HINTS = [
  [/grocer|supermarket|esselunga|lidl|aldi|conad|coop|carrefour|spesa|bazar|market/i, 'Food and groceries'],
  [/restaurant|pizza|burger|cafe|coffee|caff|bar\b|lunch|dinner|breakfast|food delivery|glovo|deliveroo|just ?eat|foodpanda/i, 'Restaurants'],
  [/fuel|petrol|diesel|benzina|gas station|octane/i, 'Fuel'],
  [/uber|taxi|bus|train|metro|ticket|parking|toll|pathao|transport/i, 'Transportation'],
  [/rent|affitto|house rent/i, 'Rent'],
  [/electric|water bill|gas bill|internet|wifi|phone bill|mobile recharge|bill|utility|bollett/i, 'Bills and utilities'],
  [/netflix|spotify|prime|youtube|icloud|subscription|abbonamento|chatgpt|claude|canva|shopify plan/i, 'Subscriptions'],
  [/facebook ads?|fb ads?|meta ads?|google ads?|tiktok ads?|\bads?\b|advert|marketing|boost|promotion|campaign|influencer/i, 'Advertising & marketing'],
  [/shipping|courier|delivery charge|dhl|fedex|ups|steadfast|redx|sundarban|post/i, 'Shipping'],
  [/stock|inventory|product purchase|wholesale|supplier|restock|goods/i, 'Stock / inventory'],
  [/domain|hosting|software|app|tool|server|plugin|theme|saas/i, 'Software & tools'],
  [/fee|commission|stripe|paypal fee|bank charge|gateway|bkash charge|nagad charge/i, 'Platform & payment fees'],
  [/tax|vat|iva|f24/i, 'Taxes'],
  [/salary|wage|staff|employee|freelancer|contractor|payroll/i, 'Salaries & contractors'],
  [/movie|cinema|game|concert|party|netflix/i, 'Entertainment'],
  [/flight|hotel|airbnb|booking|travel|trip/i, 'Travel'],
  [/doctor|medicine|pharmacy|hospital|clinic|farmacia/i, 'Other expenses'],
  [/cloth|shoes|amazon|daraz|shopping|zara|h&m/i, 'Shopping'],
];
const INCOME_HINTS = [[/salary|stipendio|payroll|wage/i, 'Salary'], [/sale|sold|order|store|shop|daraz|shopify|customer/i, 'Sales'], [/freelance|client|project|fiverr|upwork/i, 'Freelance'], [/refund|cashback|rimborso/i, 'Refunds'], [/dividend|interest|profit share/i, 'Investments income']];
/**
 * "5300 Facebook ads" → expense 5300 "Facebook ads". The number can be first or last.
 * Start with "+" (e.g. "+8000 Daraz order") to record income instead.
 */
export function parseQuick(text) {
  const raw = String(text || '').trim(); if (!raw) return null;
  const income = /^\+/.test(raw);
  const m = /(^|\s)\+?((?:\d{1,3}(?:[.,]\d{3})+|\d+)(?:[.,]\d{1,2})?)(?=\s|$)/.exec(raw);
  if (!m) return null;
  const amount = Math.abs(parseAmount(m[2]) || 0); if (!(amount > 0)) return null;
  const description = (raw.slice(0, m.index) + ' ' + raw.slice(m.index + m[0].length)).replace(/^\s*\+?\s*/, '').replace(/\s+/g, ' ').trim();
  return { amount, description, type: income ? 'income' : 'expense' };
}
/** Save a one-line entry immediately (profile = selected one, date = now, category = automatic). */
/** Partner whose name appears as a whole word in the text (e.g. "5300 ads Ali"). */
export function detectPartner(text, wsId) {
  const t = ' ' + String(text || '').toLowerCase() + ' ';
  return partnersOf(wsId).find((p) => new RegExp('[\\s,.;:-]' + p.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[\\s,.;:-]').test(t)) || null;
}
export async function quickSave(text, partnerId = null, wsId = null) {
  const q = parseQuick(text);
  if (!q) throw new Error('Type the amount and what it was for, e.g. 5300 Facebook ads');
  if (!q.description) throw new Error('Add what it was for after the amount, e.g. 5300 Facebook ads');
  const cat = guessCategory(q.description, q.type);
  const ws = writeWs(wsId); const partner = q.type === 'expense' && partnerId !== 'none' ? (partnersOf(ws).find((p) => p.id === partnerId) || detectPartner(q.description, ws)) : null;
  if (partner && (!partnerId || partnerId === 'none')) { const cleaned = q.description.replace(new RegExp('(^|\\s)' + partner.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=\\s|$)', 'i'), ' ').replace(/\s+/g, ' ').trim(); if (cleaned) q.description = cleaned; }
  const cv = toProfileAmount(q.amount, ws);
  const row = { workspace_id: ws, partner_id: partner ? partner.id : null, type: q.type, amount: cv.amount, description: q.description.slice(0, 200), occurred_at: new Date(), category_id: cat ? cat.id : null, source: 'manual', notes: cv.note };
  if (q.type === 'income') row.income_source_id = (await addSource(q.description.slice(0, 80))).id;
  await insertTransactions([row]);
  const saved = state.txs.find((x) => x.description === row.description && Number(x.amount) === cv.amount && x.workspace_id === row.workspace_id);
  toast(`${q.type === 'income' ? 'Income' : 'Expense'} ${money(q.amount, { currency: cv.from })}${cv.note ? ` = ${money(cv.amount, { currency: wsCurrency(ws) })}` : ''} · ${q.description}${cat ? ' · ' + cat.name : ''}${partner ? ' · on ' + partner.name : ''} · ${wsName(row.workspace_id)}`,
    saved ? { action: { label: 'Undo', run: () => deleteTransaction(saved.id).then(() => toast('Removed')).catch(toastError) } } : {});
  return q;
}
/** Payment proof files on an entry: list, view, add, remove (saved immediately, no need to press Save). */
function bindProofs(ov, txId) {
  const list = ov.querySelector('#proofList'), inp = ov.querySelector('#proofIn'), err = ov.querySelector('#proofErr'), btn = ov.querySelector('#proofBtnTxt');
  const kb = (n) => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  const draw = () => {
    const files = state.txs.find((t) => t.id === txId)?.attachments || [];
    list.innerHTML = files.length ? files.map((a, i) => `<div style="display:flex;align-items:center;gap:10px;padding:6px 8px;border:1px solid var(--line, rgba(127,127,127,.25));border-radius:10px">
        <span data-th="${i}" style="width:40px;height:40px;flex:none;border-radius:8px;display:grid;place-items:center;overflow:hidden;background:rgba(127,127,127,.12);font-size:11px;font-weight:700">${a.type === 'application/pdf' ? 'PDF' : icon('clip', 16)}</span>
        <span style="flex:1;min-width:0"><b style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(a.name)}</b><span class="note">${kb(a.size)} · ${date(a.at)}</span></span>
        <button type="button" class="btn sm" data-open="${i}">View</button><button type="button" class="btn sm" data-rm="${i}" aria-label="Remove ${esc(a.name)}">${icon('trash', 15)}</button></div>`).join('')
      : '<span class="note">No proof added yet.</span>';
    files.forEach((a, i) => { if (a.type.startsWith('image/')) proofUrl(a.path).then((u) => { const th = list.querySelector(`[data-th="${i}"]`); if (th) th.innerHTML = `<img src="${u}" alt="" style="width:100%;height:100%;object-fit:cover">`; }).catch(() => {}); });
    list.querySelectorAll('[data-open]').forEach((b) => b.onclick = () => { const a = files[+b.dataset.open]; const w = window.open('', '_blank');
      proofUrl(a.path).then((u) => { if (w) w.location.href = u; else location.href = u; }).catch((e) => { if (w) w.close(); toastError(e); }); });
    list.querySelectorAll('[data-rm]').forEach((b) => b.onclick = async () => {
      if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Remove?'; setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.innerHTML = icon('trash', 15); } }, 3000); return; }
      b.disabled = true; try { await removeProof(txId, files[+b.dataset.rm].path); toast('Proof removed'); draw(); } catch (e) { b.disabled = false; toastError(e); } });
  };
  inp.onchange = async () => {
    const picked = [...inp.files]; inp.value = ''; if (!picked.length) return; err.hidden = true; let ok = 0; const bad = [];
    for (let i = 0; i < picked.length; i++) { btn.textContent = `Uploading ${i + 1}/${picked.length}…`; try { await addProof(txId, picked[i]); ok++; draw(); } catch (e) { bad.push(e.message); } }
    btn.textContent = 'Add file'; if (ok) toast(ok === 1 ? 'Payment proof added' : `${ok} files added`);
    if (bad.length) { err.hidden = false; err.textContent = bad.join(' '); }
  };
  draw();
}
export function guessCategory(desc, type) {
  const kind = type === 'income' ? 'income' : 'expense'; const d = String(desc || '').trim().toLowerCase(); if (!d) return null;
  const past = state.txs.find((x) => x.type === type && x.category_id && x.description.trim().toLowerCase() === d && state.catMap.get(x.category_id)?.user_id === state.user.id);
  if (past) return state.catMap.get(past.category_id);
  for (const [re, name] of kind === 'income' ? INCOME_HINTS : CAT_HINTS) if (re.test(d)) { const c = findCategory(name, kind); if (c) return c; }
  const direct = state.cats.find((c) => c.kind === kind && d.includes(c.name.toLowerCase())); if (direct) return direct;
  return findCategory(kind === 'income' ? 'Other income' : 'Other expenses', kind);
}

export function txForm(existing = null, preset = {}) {
  if (existing && isShared(existing.workspace_id)) return; // view-only
  if (document.querySelector('.overlay #txf')) return; // never open two forms at once
  const t = existing ? { ...existing } : { type: 'expense', occurred_at: new Date().toISOString(), ...preset };
  const d = new Date(t.occurred_at);
  const dayVal = dayKey(d), timeVal = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const wsDefault = t.workspace_id && !isShared(t.workspace_id) ? t.workspace_id : writeWs();
  const pastDescs = [...new Set(state.txs.filter((x) => !isShared(x.workspace_id)).map((x) => x.description))].slice(0, 200);
  const dateFields = `<label class="field">Date<input type="date" name="day" value="${dayVal}" required></label>
          <label class="field">Time<input type="time" name="time" value="${timeVal}"></label>`;
  const body = `<form id="txf" novalidate style="display:grid;gap:14px">
      <div class="seg" id="tseg" style="justify-self:start">${[['expense', 'Expense'], ['income', 'Income']].map(([k, l]) => `<button type="button" data-t="${k}" class="${t.type === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      ${existing || preset.amount ? '' : `<label class="field">Amount and what for<input type="text" name="quick" autocomplete="off" placeholder="5300 Facebook ads" style="font-size:20px;font-weight:600;min-height:56px"></label>`}
      <label class="field" ${existing || preset.amount ? '' : 'hidden'} id="amtWrap"><span style="display:block">Amount (<span id="amtCur">${currencySymbol(existing ? wsCurrency(wsDefault) : displayCurrency())}</span>)</span><input type="number" name="amount" step="0.01" min="0.01" inputmode="decimal" required value="${t.amount ?? ''}" style="font-size:24px;font-weight:700;min-height:56px" placeholder="0"></label>
      <label class="field" ${existing || preset.amount ? '' : 'hidden'} id="descWrap"><span id="descLbl">${t.type === 'income' ? 'From (source)' : 'What for'}</span><input type="text" name="description" maxlength="200" required list="descList" autocomplete="off" value="${esc(t.description || '')}" placeholder="${t.type === 'income' ? 'e.g. Daraz order, client payment' : 'e.g. Facebook ads, courier, groceries'}"></label>
      ${existing ? `<div class="grid2">${dateFields}</div>
      <div class="field" id="proofBox"><span style="display:flex;align-items:center;justify-content:flex-start;gap:6px;flex-wrap:wrap">${icon('clip', 16)} <b>Payment proof</b> <span class="note">(photo or PDF, up to 10 MB each)</span></span>
        <div id="proofList" style="display:grid;gap:6px;margin:6px 0"></div>
        <label class="btn sm" style="justify-self:start;cursor:pointer">${icon('upload', 16)}<span id="proofBtnTxt">Add file</span><input type="file" id="proofIn" accept="${PROOF_TYPES.join(',')},.pdf,.heic" multiple hidden></label>
        <div class="note" id="proofErr" style="color:var(--neg)" hidden></div></div>` : ''}
      <div id="pChips"></div>
      <p class="note" id="autoLine" style="margin:-4px 0 0"></p>
      <details id="more" ${existing ? 'open' : ''}><summary class="small" style="cursor:pointer;font-weight:600;color:var(--ink-2)">More details (optional)</summary>
        <div class="grid2" style="margin-top:12px">
          <label class="field">Profile<select name="workspace_id">${ownWs().map((w) => `<option value="${w.id}" ${w.id === wsDefault ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select></label>
          <label class="field" id="catWrap">Category<select name="category_id"></select></label>
          ${existing ? '' : dateFields}
          <label class="field">Payment method<input type="text" name="payment_method" list="payList" maxlength="40" value="${esc(t.payment_method || '')}" placeholder="Card, Cash, bKash…"></label>
          <label class="field">Type<select name="xtype">${Object.entries(TYPE_LABEL).map(([k, l]) => `<option value="${k}" ${t.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <label class="field" style="grid-column:1/-1">Notes<textarea name="notes" maxlength="1000">${esc(t.notes || '')}</textarea></label>
        </div></details>
      <datalist id="payList">${[...PAYMENT_METHODS, 'bKash', 'Nagad'].map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
      <datalist id="descList">${pastDescs.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
      <div class="err-box" id="txErr" hidden></div>
    </form>`;
  const foot = `${existing ? `<button class="btn danger left" id="txDel">${icon('trash')}Delete</button>` : ''}<button class="btn" data-close>Cancel</button><button class="btn primary" id="txSave">${existing ? 'Save changes' : 'Save'}</button>`;
  modal({ title: existing ? 'Edit transaction' : 'Add', body, foot, onMount: (ov, close) => {
    const f = ov.querySelector('#txf'); let type = t.type; let catTouched = !!t.category_id; let partnerId = t.partner_id || null; let partnerChosen = !!existing || !!t.partner_id;
    const drawPartners = () => {
      const box = ov.querySelector('#pChips'); const list = partnersOf(f.workspace_id.value);
      if (type !== 'expense') { box.innerHTML = ''; return; }
      if (partnerId && !list.some((p) => p.id === partnerId)) partnerId = null;
      box.innerHTML = `<div class="field">Whose expense?${!partnerChosen && list.length ? ' <span class="neg">choose one</span>' : ''}<div class="chips" style="margin-top:4px">${list.map((p) => `<button type="button" class="chip ${partnerChosen && partnerId === p.id ? 'on' : ''}" data-p="${p.id}">${esc(p.name)}</button>`).join('')}<button type="button" class="chip ${partnerChosen && !partnerId ? 'on' : ''}" data-p="">Business</button><button type="button" class="chip" data-addp>+ Partner</button></div></div>`;
      box.querySelectorAll('[data-p]').forEach((b) => b.onclick = () => { partnerId = b.dataset.p || null; partnerChosen = true; drawPartners(); auto(); });
      box.querySelector('[data-addp]').onclick = async () => { const name = await askName(); if (!name) return; try { const p = await addPartner(f.workspace_id.value, name); partnerId = p.id; partnerChosen = true; drawPartners(); auto(); } catch (e) { toastError(e); } };
    };
    const askName = () => new Promise((res) => { const box = ov.querySelector('#pChips'); const wrap = document.createElement('div'); wrap.className = 'row'; wrap.style.marginTop = '6px'; wrap.innerHTML = '<input type="text" maxlength="60" placeholder="Partner name" style="flex:1;min-height:38px"><button type="button" class="btn sm primary">Add</button>'; box.appendChild(wrap); const i = wrap.querySelector('input'); i.focus(); const done = () => { const v = i.value.trim(); wrap.remove(); res(v); }; wrap.querySelector('button').onclick = done; i.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); done(); } }; });
    const auto = () => {
      const kind = type === 'income' ? 'income' : 'expense';
      ov.querySelector('#catWrap').hidden = !(type === 'income' || type === 'expense');
      const g = guessCategory(f.description.value, type);
      if (!catTouched) f.category_id.value = g ? g.id : '';
      const ws = ownWs().find((w) => w.id === f.workspace_id.value);
      const cat = state.catMap.get(f.category_id.value);
      ov.querySelector('#autoLine').textContent = `${ws ? ws.name : ''}${type === 'expense' && partnerId ? ' · on ' + partnerName(partnerId) : ''} · ${f.day.value === dayKey(new Date()) ? 'Today' : date(f.day.value)} ${f.time.value}${type === 'income' || type === 'expense' ? ` · ${cat ? cat.name : 'No category'}${catTouched ? '' : ' (auto)'}` : ' · ' + TYPE_LABEL[type]}`;
      ov.querySelector('#descLbl').textContent = type === 'income' ? 'From (source)' : 'What for';
    };
    const fillCats = () => {
      const kind = type === 'income' ? 'income' : 'expense'; const sel = f.category_id; const keep = sel.value || t.category_id;
      sel.innerHTML = '<option value="">— No category —</option>' + state.cats.filter((c) => c.kind === kind).map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
      if (keep && [...sel.options].some((o) => o.value === keep)) sel.value = keep; auto();
    };
    const setType = (k) => { type = k; f.xtype.value = k; ov.querySelectorAll('#tseg button').forEach((x) => x.classList.toggle('on', x.dataset.t === k)); if (!existing) catTouched = false; fillCats(); drawPartners(); };
    fillCats(); drawPartners();
    ov.querySelector('#tseg').onclick = (e) => { const b = e.target.closest('button'); if (b) { setType(b.dataset.t); (f.quick || (f.amount.value ? f.description : f.amount)).focus(); if (f.quick) f.quick.oninput(); } };
    f.xtype.onchange = () => setType(f.xtype.value);
    if (f.quick) f.quick.oninput = () => { const q = parseQuick(f.quick.value); f.amount.value = q ? q.amount : ''; f.description.value = q ? q.description : '';
      if (q && /^\s*\+/.test(f.quick.value) && type !== 'income') setType('income');
      const dp = q && type === 'expense' ? detectPartner(q.description, f.workspace_id.value) : null; if (dp && (!partnerChosen || partnerId !== dp.id)) { partnerId = dp.id; partnerChosen = true; drawPartners(); }
      auto();
      ov.querySelector('#autoLine').textContent = q && q.description ? `${type === 'income' ? 'Income' : 'Expense'} ${money(q.amount, { currency: wsCurrency(f.workspace_id.value) })} · ${q.description} · ` + ov.querySelector('#autoLine').textContent : 'Type the amount, then what it was for. Start with + for income.'; };
    f.description.oninput = auto; f.workspace_id.onchange = () => { drawPartners(); auto(); const ac = ov.querySelector('#amtCur'); if (ac && existing) ac.textContent = currencySymbol(wsCurrency(f.workspace_id.value)); }; f.day.onchange = auto; f.time.onchange = auto;
    f.category_id.onchange = () => { catTouched = true; auto(); };
    f.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); ov.querySelector('#txSave').click(); } });
    setTimeout(() => (f.quick || f.amount).focus(), 40); if (f.quick) f.quick.oninput();
    if (existing) bindProofs(ov, existing.id);
    ov.querySelector('#txSave').onclick = (e) => busy(e.currentTarget, async () => {
      const v = Object.fromEntries(new FormData(f).entries());
      const when = new Date(`${v.day || dayKey(new Date())}T${v.time || '12:00'}`);
      const errs = [];
      if (!(Number(v.amount) > 0) && !f.quick) errs.push('Enter an amount greater than 0.');
      if (!(Number(v.amount) > 0) || !v.description.trim()) errs.push(f.quick ? 'Type the amount, then what it was for — e.g. 5300 Facebook ads' : type === 'income' ? 'Add where it came from.' : 'Add what it was for.');
      if (isNaN(when)) errs.push('Choose a valid date.');
      if (type === 'expense' && partnersOf(v.workspace_id).length && !partnerChosen) errs.push('Choose whose expense this is (a partner or Business).');
      if (errs.length) { const b = ov.querySelector('#txErr'); b.hidden = false; b.textContent = errs.join(' '); return; }
      const isIE = type === 'income' || type === 'expense';
      let amt = v.amount;
      if (!existing) { const cv = toProfileAmount(v.amount, v.workspace_id); amt = cv.amount; if (cv.note) v.notes = v.notes ? `${v.notes}\n${cv.note}` : cv.note; }
      const row = { workspace_id: v.workspace_id, partner_id: type === 'expense' ? partnerId : null, type, amount: amt, description: v.description.trim(), occurred_at: when,
        category_id: isIE ? (v.category_id || (guessCategory(v.description, type) || {}).id || null) : null,
        payment_method: v.payment_method || null, notes: v.notes || null, source: existing ? existing.source : (t.source || 'manual') };
      if (type === 'income') row.income_source_id = (await addSource(v.description.trim().slice(0, 80))).id;
      if (existing) await updateTransaction(existing.id, row); else await insertTransactions([row]);
      close(); const c = state.catMap.get(row.category_id);
      toast(existing ? 'Transaction updated' : `Saved · ${money(Number(v.amount), { currency: wsCurrency(v.workspace_id) })}${c ? ' · ' + c.name : ''}`);
    }).catch(() => {});
    if (existing) ov.querySelector('#txDel').onclick = async () => { close(); await removeTx(existing); };
  } });
}
export async function removeTx(t) {
  if (!(await confirmDialog('Delete transaction?', `${t.description} · ${money(Number(t.amount), { currency: wsCurrency(t.workspace_id) })} on ${date(t.occurred_at)} ${time(t.occurred_at)}`))) return;
  try { await deleteTransaction(t.id); toast('Transaction deleted', { action: { label: 'Undo', run: () => restoreTransaction(t).then(() => toast('Restored')).catch(toastError) } }); }
  catch (e) { toastError(e); }
}

// ---------------- start ----------------
async function start() {
  root.innerHTML = '<div class="loading"><div class="spinner" role="status" aria-label="Loading your data"></div></div>';
  try { await loadAll(); } catch (e) { authScreen('signin', 'Error: ' + e.message); return; }
  shell(); route();
  oneTimeMoveDecToNov().catch((e) => toastError(e));
}
/** One-time request (24 Dec 2026): move December 2026 expenses of "Adx Mumeet And Ridoy expenses" to November.
 *  Asks first; nothing changes unless you tap Yes. Same day and time (31 Dec → 30 Nov). Undo available. */
async function oneTimeMoveDecToNov() {
  const KEY = 'mma-move-dec-nov-2026';
  try { if (localStorage.getItem(KEY)) return; } catch (e) { return; }
  if (new Date() > new Date('2027-01-31')) return;
  const ws = state.workspaces.find((w) => w.user_id === state.user.id && w.name.trim().toLowerCase() === 'adx mumeet and ridoy expenses'); if (!ws) return;
  const CUTOFF = '2026-12-24T14:00:00Z'; // only entries that existed when this was asked for
  const list = state.txs.filter((t) => t.workspace_id === ws.id && t.type === 'expense' && dayKey(new Date(t.occurred_at)).startsWith('2026-12') && (!t.created_at || t.created_at <= CUTOFF));
  if (!list.length) { try { localStorage.setItem(KEY, 'nothing'); } catch (e) {} return; }
  const total = list.reduce((a, t) => a + Number(t.amount), 0);
  const ok = await confirmDialog('Move December expenses to November?', `${list.length} expense${list.length > 1 ? 's' : ''} in "${ws.name}" dated December 2026 (total ${money(total, { currency: wsCurrency(ws.id) })}) will move to November 2026, keeping the same day and time (31 December becomes 30 November). Income and other profiles are not touched. You can undo right after.`, 'Move to November', false);
  if (!ok) { try { localStorage.setItem(KEY, 'declined'); } catch (e) {} toast('Nothing was moved.'); return; }
  const backup = list.map((t) => [t.id, t.occurred_at]);
  try { localStorage.setItem(KEY + '-backup', JSON.stringify(backup)); } catch (e) {}
  toast(`Moving ${list.length} expenses…`); let moved = 0; const failed = [];
  {
    for (const t of list) {
      const d = new Date(t.occurred_at); const n = new Date(2026, 10, Math.min(d.getDate(), 30), d.getHours(), d.getMinutes(), d.getSeconds());
      const { error } = await sb.from('transactions').update({ occurred_at: n.toISOString() }).eq('id', t.id);
      if (error) failed.push(t.description); else moved++;
    }
  }
  try { localStorage.setItem(KEY, 'done'); } catch (e) {}
  await loadAll();
  toast(`Moved ${moved} expense${moved === 1 ? '' : 's'} to November${failed.length ? ` (${failed.length} could not be moved)` : ''}.`, { action: { label: 'Undo', run: async () => {
    for (const [id, at] of backup) await sb.from('transactions').update({ occurred_at: at }).eq('id', id);
    await loadAll(); toast('Undone: the expenses are back in December.'); } }, ms: 20000 });
}
onChange(() => { if (ui.route !== 'assistant') render(); }); // the chat keeps its own state
onAlert(({ wsId, sent, emails }) => { for (const a of sent) toast(a.ok ? `${a.level === 'reached' ? '🚨 Limit reached' : '⚠️ ' + a.pct + '% of limit'} · ${a.label} · ${wsName(wsId)} — email sent to ${(emails || []).join(', ')}` : `Alert for ${a.label} could not be emailed: ${a.error}`, { error: !a.ok, ms: 9000 }); });
window.addEventListener('hashchange', route);

sb.auth.onAuthStateChange((event) => {
  if (event === 'PASSWORD_RECOVERY') authScreen('newpass');
  if (event === 'SIGNED_OUT' && state.loaded) { state.loaded = false; authScreen('signin'); }
});

(async () => {
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  const hash = location.hash;
  if (/type=recovery/.test(hash)) return; // handled by PASSWORD_RECOVERY
  const { data } = await sb.auth.getSession();
  if (data.session) start(); else authScreen('signin', /error_description=/.test(hash) ? 'Error: ' + decodeURIComponent((hash.match(/error_description=([^&]+)/) || [])[1] || '').replace(/\+/g, ' ') : '');
})();
