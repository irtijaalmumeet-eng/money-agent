// App shell: authentication, sidebar navigation, routing, shared transaction form.
import { V, ownWs, isShared, readOnly, wsName, setWs, writeWs } from './store.js';
import { ADMIN_EMAILS } from './config.js';
import { updateProfile } from './store.js';
import { sb, state, onChange, loadAll, signIn, signUp, sendReset, updatePassword, signOut, insertTransactions, updateTransaction, deleteTransaction, restoreTransaction, addSource } from './store.js';
import { icon, toast, toastError, modal, busy, destroyCharts, confirmDialog } from './ui.js';
import { esc, money, date, time, TYPE_LABEL, PAYMENT_METHODS, currencySymbol, CURRENCIES, getCurrency } from './fmt.js';
import { dayKey } from './finance.js';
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
        <label class="field" style="display:flex;align-items:center;gap:8px" title="Currency"><span class="small hide-sm">Currency</span><select id="curSel" style="min-height:38px;width:auto;max-width:120px;font-weight:600" aria-label="Currency"></select></label>
        <label class="field" style="display:flex;align-items:center;gap:8px" id="monthWrap"><span class="small">Month</span><input type="month" id="month" style="min-height:38px;width:auto"></label>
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
  cur.onchange = async () => { const c = cur.value; try { await updateProfile({ currency: c }); toast(`Currency: ${c}. Amounts are shown in ${c}; they are not converted.`); } catch (e) { toastError(e); cur.value = getCurrency(); } };
  const m = root.querySelector('#month'); m.value = ui.month;
  m.onchange = () => { if (/^\d{4}-\d{2}$/.test(m.value)) { ui.month = m.value; render(); } };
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
  let r = VIEWS[ui.route] ? ui.route : 'overview';
  if (r === 'assistant' && !isAdmin()) r = 'overview';
  document.body.classList.toggle('ro', readOnly());
  syncWsSelect(); { const cs = document.getElementById("curSel"); if (cs) cs.value = getCurrency(); }
  document.querySelectorAll('.nav a').forEach((a) => a.classList.toggle('on', a.dataset.r === r));
  document.getElementById('monthWrap').hidden = !['overview', 'income', 'expenses', 'budgets'].includes(r);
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
export function txForm(existing = null, preset = {}) {
  if (existing && isShared(existing.workspace_id)) return; // view-only
  const t = existing ? { ...existing } : { type: 'expense', occurred_at: new Date().toISOString(), ...preset };
  const d = new Date(t.occurred_at);
  const dayVal = dayKey(d), timeVal = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const body = `<form id="txf" class="grid2" novalidate>
      <div style="grid-column:1/-1" class="seg" id="tseg">${Object.entries(TYPE_LABEL).map(([k, l]) => `<button type="button" data-t="${k}" class="${t.type === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <label class="field" style="grid-column:1/-1">Profile<select name="workspace_id">${ownWs().map((w) => `<option value="${w.id}" ${w.id === (t.workspace_id && !isShared(t.workspace_id) ? t.workspace_id : writeWs()) ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select></label>
      <label class="field">Amount (${currencySymbol()})<input type="number" name="amount" step="0.01" min="0.01" inputmode="decimal" required value="${t.amount ?? ''}"></label>
      <label class="field">Description<input type="text" name="description" maxlength="200" required value="${esc(t.description || '')}" placeholder="e.g. Groceries at Esselunga"></label>
      <label class="field">Date<input type="date" name="day" required value="${dayVal}"></label>
      <label class="field">Time<input type="time" name="time" value="${timeVal}"></label>
      <label class="field" id="catWrap">Category<select name="category_id"></select></label>
      <label class="field" id="srcWrap">Income source<input type="text" name="source" list="srcList" maxlength="80" placeholder="e.g. Online store" value="${esc(t.income_source_name || '')}"></label>
      <label class="field">Payment method<input type="text" name="payment_method" list="payList" maxlength="40" value="${esc(t.payment_method || '')}" placeholder="Card, Cash…"></label>
      <label class="field" style="grid-column:1/-1">Notes<textarea name="notes" maxlength="1000">${esc(t.notes || '')}</textarea></label>
      <datalist id="payList">${PAYMENT_METHODS.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
      <datalist id="srcList">${state.sources.map((s) => `<option value="${esc(s.name)}">`).join('')}</datalist>
      <div class="err-box" id="txErr" hidden style="grid-column:1/-1"></div>
    </form>`;
  const foot = `${existing ? `<button class="btn danger left" id="txDel">${icon('trash')}Delete</button>` : ''}<button class="btn" data-close>Cancel</button><button class="btn primary" id="txSave">${existing ? 'Save changes' : 'Add transaction'}</button>`;
  modal({ title: existing ? 'Edit transaction' : 'New transaction', body, foot, onMount: (ov, close) => {
    const f = ov.querySelector('#txf'); let type = t.type;
    const fillCats = () => {
      const kind = type === 'income' ? 'income' : 'expense';
      ov.querySelector('#catWrap').hidden = !(type === 'income' || type === 'expense');
      ov.querySelector('#srcWrap').hidden = type !== 'income';
      const sel = f.category_id;
      sel.innerHTML = '<option value="">— No category —</option>' + state.cats.filter((c) => c.kind === kind).map((c) => `<option value="${c.id}" ${c.id === t.category_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
    };
    fillCats();
    ov.querySelector('#tseg').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; type = b.dataset.t; ov.querySelectorAll('#tseg button').forEach((x) => x.classList.toggle('on', x === b)); fillCats(); };
    ov.querySelector('#txSave').onclick = (e) => busy(e.currentTarget, async () => {
      const v = Object.fromEntries(new FormData(f).entries());
      const when = new Date(`${v.day}T${v.time || '12:00'}`);
      const row = { workspace_id: v.workspace_id, type, amount: v.amount, description: v.description, occurred_at: when, category_id: type === 'income' || type === 'expense' ? v.category_id || null : null,
        payment_method: v.payment_method || null, notes: v.notes || null, source: existing ? existing.source : (t.source || 'manual') };
      const errs = [];
      if (!(Number(v.amount) > 0)) errs.push('Enter an amount greater than 0.');
      if (!v.description.trim()) errs.push('Add a description.');
      if (isNaN(when)) errs.push('Choose a valid date.');
      if (errs.length) { const b = ov.querySelector('#txErr'); b.hidden = false; b.textContent = errs.join(' '); return; }
      if (type === 'income' && v.source.trim()) row.income_source_id = (await addSource(v.source)).id;
      if (existing) await updateTransaction(existing.id, row); else await insertTransactions([row]);
      close(); toast(existing ? 'Transaction updated' : 'Transaction saved');
    }).catch(() => {});
    if (existing) ov.querySelector('#txDel').onclick = async () => { close(); await removeTx(existing); };
  } });
}
export async function removeTx(t) {
  if (!(await confirmDialog('Delete transaction?', `${t.description} · ${money(Number(t.amount))} on ${date(t.occurred_at)} ${time(t.occurred_at)}`))) return;
  try { await deleteTransaction(t.id); toast('Transaction deleted', { action: { label: 'Undo', run: () => restoreTransaction(t).then(() => toast('Restored')).catch(toastError) } }); }
  catch (e) { toastError(e); }
}

// ---------------- start ----------------
async function start() {
  root.innerHTML = '<div class="loading"><div class="spinner" role="status" aria-label="Loading your data"></div></div>';
  try { await loadAll(); } catch (e) { authScreen('signin', 'Error: ' + e.message); return; }
  shell(); route();
}
onChange(() => { if (ui.route !== 'assistant') render(); }); // the chat keeps its own state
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
