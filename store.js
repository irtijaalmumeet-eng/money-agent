// Data layer: Supabase auth + every read/write. All rows are protected by Row Level Security,
// so a signed-in user can only ever load or change their own data.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { setCurrency } from './fmt.js';
import { loadRates, rate, snapshot, frozenRate } from './fx.js';
export { ratesInfo } from './fx.js';

export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

export const state = {
  user: null, profile: null, loaded: false, workspaces: [], ws: 'all', members: [], partners: [], alertSettings: [], alertLog: [],
  txs: [], cats: [], catMap: new Map(), sources: [], srcMap: new Map(),
  invs: [], invTxs: [], prices: [], budgets: [], goals: [], recurring: [], dataSources: [], imports: [],
};

const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);
let version = 0;
const emit = () => { version++; listeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } }); };

function check({ data, error }) {
  if (error) { const e = new Error(friendly(error)); e.raw = error; throw e; }
  return data;
}
function friendly(err) {
  const m = err.message || String(err);
  if (/JWT|session|not authenticated/i.test(m)) return 'Your session expired — please sign in again.';
  if (/violates check constraint/i.test(m)) return 'Some values are not valid (check amounts and text lengths).';
  if (/duplicate key/i.test(m)) return 'That item already exists.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'No connection to the server. Check your internet and try again.';
  return m;
}

async function fetchAll(table, order = 'created_at', asc = true) {
  const out = []; const size = 1000;
  for (let from = 0; ; from += size) {
    const rows = check(await sb.from(table).select('*').order(order, { ascending: asc }).range(from, from + size - 1));
    out.push(...rows); if (rows.length < size) break;
  }
  return out;
}

// ---------------- Auth ----------------
export async function getSession() { const { data } = await sb.auth.getSession(); return data.session; }
export const signIn = async (email, password) => check(await sb.auth.signInWithPassword({ email, password }));
export const signUp = async (email, password) => check(await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } }));
export const sendReset = async (email) => check(await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname }));
export const updatePassword = async (password) => check(await sb.auth.updateUser({ password }));
export const signOut = async () => { await sb.auth.signOut(); };

// ---------------- Load ----------------
let recurringChecked = false;
export async function loadAll() {
  const { data: { user } } = await sb.auth.getUser();
  if (!user) throw new Error('Not signed in');
  state.user = user;
  if (!recurringChecked) { recurringChecked = true; try { await sb.rpc('process_recurring'); } catch (e) { console.warn('recurring', e); } }
  const ratesP = loadRates();
  let [alertSettings, alertLog, partners, members, workspaces, profile, cats, sources, txs, invs, invTxs, prices, budgets, goals, recurring, dataSources, imports] = await Promise.all([
    fetchAll('alert_settings', 'updated_at').catch(() => []), fetchAll('alert_log', 'created_at', false).catch(() => []), fetchAll('partners'), fetchAll('workspace_members'), fetchAll('workspaces', 'sort_order'),
    sb.from('profiles').select('*').eq('id', user.id).maybeSingle().then(check),
    fetchAll('categories', 'sort_order'), fetchAll('income_sources', 'name'),
    fetchAll('transactions', 'occurred_at', false), fetchAll('investments'), fetchAll('investment_transactions', 'occurred_at'),
    fetchAll('investment_prices', 'recorded_at'), fetchAll('budgets'), fetchAll('financial_goals'),
    fetchAll('recurring_transactions', 'next_date'), fetchAll('data_sources'), fetchAll('import_batches', 'created_at', false),
  ]);
  state.profile = profile || { id: user.id, currency: 'EUR', opening_balance: 0, opening_savings: 0, ai_model: 'claude-haiku-5-5' };
  if (!profile) { try { await sb.from('profiles').insert({ id: user.id }); } catch (e) { /* trigger normally creates it */ } }
  setCurrency(state.profile.currency);
  state.workspaces = workspaces.sort((a, b) => (a.user_id === user.id ? 0 : 1) - (b.user_id === user.id ? 0 : 1) || a.sort_order - b.sort_order); state.members = members; state.partners = partners; state.alertSettings = alertSettings; state.alertLog = alertLog;
  try { const saved = localStorage.getItem('mma-ws'); state.ws = saved && (saved === 'all' || workspaces.some((w) => w.id === saved)) ? saved : 'all'; } catch (e) { state.ws = 'all'; }
  const allCats = cats; cats = cats.filter((c) => c.user_id === user.id);
  Object.assign(state, { cats, sources, invs, invTxs, prices, budgets, goals, recurring, dataSources, imports });
  state.catMap = new Map(allCats.map((c) => [c.id, c]));
  state.srcMap = new Map(sources.map((s) => [s.id, s]));
  state.txs = txs.map(decorate);
  await ratesP;
  state.loaded = true;
  emit();
  ownWs().forEach((w) => queueAlertCheck(w.id)); // catch limits crossed by recurring entries
}
/** Give the value in EUR/USDT/BDT, at the rate of the entry's own day, to entries that don't have it yet. */
let backfilling = false;
async function backfillFx() {
  if (backfilling) return; backfilling = true;
  try {
    const own = new Set(ownWs().map((w) => w.id));
    const todo = state.txs.filter((t) => own.has(t.workspace_id) && (!t.fx || !t.fx.r || t.fx.c !== wsCurrency(t.workspace_id)));
    if (!todo.length) return;
    let done = 0;
    for (let i = 0; i < todo.length; i += 6) {
      await Promise.all(todo.slice(i, i + 6).map(async (t) => {
        const fx = await fxFor(t.amount, t.workspace_id, t.occurred_at); if (!fx) return;
        const { error } = await sb.from('transactions').update({ fx }).eq('id', t.id);
        if (!error) { t.fx = fx; done++; }
      }));
    }
    if (done) emit();
  } catch (e) { console.warn('fx backfill', e); } finally { backfilling = false; }
}
async function fxFor(amount, wsId, when) {
  const d = new Date(when); const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const c = wsCurrency(wsId); const snap = await snapshot(amount, c, day);
  return snap ? { ...snap, c } : null;
}
async function withFx(rows) { await Promise.all(rows.map(async (r) => { r.fx = await fxFor(r.amount, r.workspace_id, r.occurred_at); })); return rows; }
/** Refresh exchange rates (hourly) and redraw. */
export async function refreshRates() { await loadRates(true); emit(); }
function decorate(t) { const s = state.srcMap.get(t.income_source_id); return { ...t, income_source_name: s ? s.name : null }; }

async function reload(...tables) {
  const map = {
    transactions: async () => { state.txs = (await fetchAll('transactions', 'occurred_at', false)).map(decorate); },
    categories: async () => { const all = await fetchAll('categories', 'sort_order'); state.cats = all.filter((c) => c.user_id === state.user.id); state.catMap = new Map(all.map((c) => [c.id, c])); },
    workspace_members: async () => { state.members = await fetchAll('workspace_members'); },
    partners: async () => { state.partners = await fetchAll('partners'); },
    alert_settings: async () => { state.alertSettings = await fetchAll('alert_settings', 'updated_at'); },
    alert_log: async () => { state.alertLog = await fetchAll('alert_log', 'created_at', false); },
    income_sources: async () => { state.sources = await fetchAll('income_sources', 'name'); state.srcMap = new Map(state.sources.map((s) => [s.id, s])); state.txs = state.txs.map(decorate); },
    investments: async () => { state.invs = await fetchAll('investments'); },
    investment_transactions: async () => { state.invTxs = await fetchAll('investment_transactions', 'occurred_at'); },
    investment_prices: async () => { state.prices = await fetchAll('investment_prices', 'recorded_at'); },
    budgets: async () => { state.budgets = await fetchAll('budgets'); },
    financial_goals: async () => { state.goals = await fetchAll('financial_goals'); },
    recurring_transactions: async () => { state.recurring = await fetchAll('recurring_transactions', 'next_date'); },
    data_sources: async () => { state.dataSources = await fetchAll('data_sources'); },
    import_batches: async () => { state.imports = await fetchAll('import_batches', 'created_at', false); },
    workspaces: async () => { state.workspaces = await fetchAll('workspaces', 'sort_order'); if (state.ws !== 'all' && !state.workspaces.some((w) => w.id === state.ws)) setWs('all', false); },
    profiles: async () => { state.profile = check(await sb.from('profiles').select('*').eq('id', state.user.id).single()); setCurrency(state.profile.currency); },
  };
  await Promise.all(tables.map((t) => map[t]()));
  emit();
}

// ---------------- Profiles (workspaces) ----------------
export function setWs(id, notify = true) { state.ws = id; try { localStorage.setItem('mma-ws', id); } catch (e) {} if (notify) emit(); else version++; }
export const ownWs = () => state.workspaces.filter((w) => w.user_id === state.user?.id);
/** Your profiles that count in the "All my profiles" totals (each profile can be switched off). */
export const totalWs = () => ownWs().filter((w) => w.in_total !== false);
export const isShared = (id) => { const w = state.workspaces.find((x) => x.id === id); return !!w && w.user_id !== state.user?.id; };
/** True when the selected profile was shared with me read-only. */
export const readOnly = () => state.ws !== 'all' && isShared(state.ws);
export const personalWs = () => ownWs().find((w) => w.kind === 'personal') || ownWs()[0];
/** Profile used for new records: the selected one, or Personal when "All profiles" is selected. */
export const writeWs = (preferred) => preferred || (state.ws !== 'all' && !isShared(state.ws) ? state.ws : (personalWs() || {}).id) || null;
export const wsName = (id) => (state.workspaces.find((w) => w.id === id) || {}).name || '';
export function findWs(name) {
  if (!name) return null; const n = String(name).toLowerCase().trim(); if (n === 'all') return 'all';
  const w = state.workspaces.find((x) => x.name.toLowerCase() === n) || state.workspaces.find((x) => x.name.toLowerCase().includes(n) || n.includes(x.name.toLowerCase()));
  return w ? w.id : null;
}
// ---------------- Currencies ----------------
export const wsCurrency = (id) => (state.workspaces.find((w) => w.id === id) || {}).currency || state.profile?.currency || 'EUR';
/** Currency the screen is shown in: the selected profile's own currency, or the chosen currency for "All my profiles". */
export const displayCurrency = (ws = state.ws) => ws === 'all' ? (state.profile?.currency || 'EUR') : (viewCur()[ws] || wsCurrency(ws));
/** "Show in" choice for a single profile (this device only). Never changes what the profile records in. */
const viewCur = () => { try { return JSON.parse(localStorage.getItem('mma-view-cur') || '{}'); } catch (e) { return {}; } };
export function setViewCurrency(ws, c) {
  const m = viewCur(); if (!c || c === wsCurrency(ws)) delete m[ws]; else m[ws] = c;
  try { localStorage.setItem('mma-view-cur', JSON.stringify(m)); } catch (e) {} emit();
}
/** Currencies that could not be converted because no exchange rate is available. */
export const fxMissing = new Set();
const r2c = (v) => v == null ? v : Math.round(Number(v) * 100) / 100;

const vcache = new Map();
/**
 * Records of one profile (or all of yours). With `to` (or in "All my profiles"), every amount is
 * converted from its profile's currency into `to` at the live exchange rate.
 */
export function V(ws = state.ws, to = null) {
  if (ws === 'all' && !to) to = displayCurrency('all');
  if (ws !== 'all' && !to && displayCurrency(ws) !== wsCurrency(ws)) to = displayCurrency(ws);
  const key = version + ':' + ws + ':' + (to || '');
  if (vcache.has(key)) return vcache.get(key);
  if (vcache.size > 40) vcache.clear();
  const own = new Set(totalWs().map((w) => w.id));
  const f = ws === 'all' ? (x) => own.has(x.workspace_id) : (x) => x.workspace_id === ws;
  const invs0 = state.invs.filter(f); const ids = new Set(invs0.map((i) => i.id));
  const wss = ws === 'all' ? totalWs() : state.workspaces.filter((w) => w.id === ws);
  const invWs = new Map(invs0.map((i) => [i.id, i.workspace_id]));
  const conv = (list, wsOf, fields) => !to ? list : list.map((x) => {
    const from = wsCurrency(wsOf(x)); if (from === to) return x;
    const k = rate(from, to); if (k == null) { fxMissing.add(from); return x; }
    const y = { ...x, orig_currency: from }; for (const fld of fields) if (x[fld] != null) { y['orig_' + fld] = x[fld]; y[fld] = fld === 'price' || fld === 'current_price' ? Number(x[fld]) * k : r2c(Number(x[fld]) * k); }
    return y;
  });
  const byWs = (x) => x.workspace_id;
  const val = {
    ws, currency: to || displayCurrency(ws), converted: !!to,
    txs: conv(state.txs.filter(f), byWs, ['amount']),
    invs: conv(invs0, byWs, ['current_price', 'current_value']),
    invTxs: conv(state.invTxs.filter((t) => ids.has(t.investment_id)), (t) => invWs.get(t.investment_id), ['amount', 'fees', 'price']),
    prices: conv(state.prices.filter((p) => ids.has(p.investment_id)), (p) => invWs.get(p.investment_id), ['price', 'value']),
    budgets: conv(state.budgets.filter(f), byWs, ['amount']), partners: state.partners.filter(f),
    goals: conv(state.goals.filter(f), byWs, ['target_amount', 'saved_amount']), recurring: conv(state.recurring.filter(f), byWs, ['amount']), imports: state.imports.filter(f),
    opening: wss.reduce((o, w) => { const k = to ? (rate(wsCurrency(w.id), to) ?? 1) : 1; o.opening_balance += Number(w.opening_balance || 0) * k; o.opening_savings += Number(w.opening_savings || 0) * k; return o; }, { opening_balance: 0, opening_savings: 0 }),
  };
  vcache.set(key, val); return val;
}
export async function addWorkspace(name, kind = 'business') {
  name = String(name || '').trim(); if (!name) throw new Error('Name is required.');
  if (state.workspaces.some((w) => w.name.toLowerCase() === name.toLowerCase())) throw new Error('A profile with that name already exists.');
  const colors = ['#2563eb', '#f97316', '#7c3aed', '#db2777', '#0ea5e9', '#eab308', '#14b8a6'];
  const row = check(await sb.from('workspaces').insert({ name: name.slice(0, 60), kind, sort_order: state.workspaces.length, color: colors[state.workspaces.length % colors.length] }).select().single());
  await reload('workspaces'); return row;
}
export async function updateWorkspace(id, patch) {
  if (patch.name != null) { patch.name = String(patch.name).trim(); if (!patch.name) throw new Error('Name is required.');
    if (state.workspaces.some((w) => w.id !== id && w.name.toLowerCase() === patch.name.toLowerCase())) throw new Error('A profile with that name already exists.'); }
  check(await sb.from('workspaces').update(patch).eq('id', id)); await reload('workspaces');
}
export const partnerName = (id) => (state.partners.find((p) => p.id === id) || {}).name || '';
export const partnersOf = (wsId) => state.partners.filter((p) => p.workspace_id === wsId).sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
export async function addPartner(workspace_id, name) {
  name = String(name || '').trim(); if (!name) throw new Error('Enter the partner name.');
  if (!workspace_id || isShared(workspace_id)) throw new Error('Choose one of your profiles first.');
  if (partnersOf(workspace_id).some((p) => p.name.toLowerCase() === name.toLowerCase())) throw new Error('That partner already exists in this profile.');
  const row = check(await sb.from('partners').insert({ workspace_id, name: name.slice(0, 60) }).select().single()); await reload('partners'); return row;
}
export async function renamePartner(id, name) { name = String(name || '').trim(); if (!name) throw new Error('Enter the partner name.'); check(await sb.from('partners').update({ name: name.slice(0, 60) }).eq('id', id)); await reload('partners'); }
export async function deletePartner(id) { check(await sb.from('partners').delete().eq('id', id)); await reload('partners', 'transactions'); }
export async function addMember(workspace_id, email) {
  email = String(email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Enter a valid email address.');
  if (email === String(state.user.email).toLowerCase()) throw new Error('That is your own email.');
  check(await sb.from('workspace_members').insert({ workspace_id, email, role: 'viewer' })); await reload('workspace_members');
}
export async function removeMember(id) { check(await sb.from('workspace_members').delete().eq('id', id)); await reload('workspace_members'); }
export async function deleteWorkspace(id) {
  if (ownWs().length <= 1) throw new Error('You need at least one profile.');
  check(await sb.from('workspaces').delete().eq('id', id));
  if (state.ws === id) setWs('all', false);
  await loadAll();
}

// ---------------- Validation ----------------
const TYPES = ['income', 'expense', 'savings_deposit', 'savings_withdrawal'];
export function validateTx(t) {
  const errs = [];
  const amount = Number(t.amount);
  if (!isFinite(amount) || amount <= 0) errs.push('Amount must be greater than 0.');
  if (amount >= 1e11) errs.push('Amount is too large.');
  if (!TYPES.includes(t.type)) errs.push('Choose a type.');
  if (!t.description || !String(t.description).trim()) errs.push('Add a description.');
  if (String(t.description || '').length > 200) errs.push('Description is too long (max 200).');
  const d = new Date(t.occurred_at); if (isNaN(d)) errs.push('Date is not valid.');
  if (t.category_id && !state.catMap.has(t.category_id)) errs.push('Unknown category.');
  if (t.workspace_id && !state.workspaces.some((w) => w.id === t.workspace_id)) errs.push('Unknown profile.');
  return errs;
}
function cleanTx(t) {
  return {
    workspace_id: writeWs(t.workspace_id), partner_id: t.type === 'expense' && t.partner_id ? t.partner_id : null, occurred_at: new Date(t.occurred_at).toISOString(), description: String(t.description).trim().slice(0, 200),
    amount: Math.round(Number(t.amount) * 100) / 100, type: t.type, category_id: t.category_id || null,
    income_source_id: t.income_source_id || null, payment_method: t.payment_method ? String(t.payment_method).slice(0, 40) : null,
    notes: t.notes ? String(t.notes).slice(0, 1000) : null, source: t.source || 'manual',
    ...(t.external_id ? { external_id: t.external_id } : {}), ...(t.import_batch_id ? { import_batch_id: t.import_batch_id } : {}),
  };
}

// ---------------- Transactions ----------------
// ---------------- Budget email alerts ----------------
const alertListeners = new Set();
export const onAlert = (fn) => alertListeners.add(fn);
const pending = new Map(); let alertTimer = null;
/** After any change, check the touched profile+month limits (debounced) and email alerts if needed. */
export function queueAlertCheck(wsId, when = new Date()) {
  if (!wsId || isShared(wsId)) return;
  const s = state.alertSettings.find((x) => x.workspace_id === wsId); if (!s || !s.enabled || !(s.emails || []).length) return;
  const d = new Date(when); pending.set(wsId + '|' + d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'), { wsId, y: d.getFullYear(), m: d.getMonth() });
  clearTimeout(alertTimer); alertTimer = setTimeout(runAlertChecks, 1200);
}
async function runAlertChecks() {
  const jobs = [...pending.values()]; pending.clear(); let any = false;
  for (const j of jobs) {
    const from = new Date(j.y, j.m, 1, 0, 0, 0), to = new Date(j.y, j.m + 1, 0, 23, 59, 59, 999);
    try {
      const { data, error } = await sb.functions.invoke('budget-alerts', { body: { workspace_id: j.wsId, month: `${j.y}-${String(j.m + 1).padStart(2, '0')}`, from: from.toISOString(), to: to.toISOString() } });
      if (error) throw error;
      if (data && data.sent && data.sent.length) { any = true; alertListeners.forEach((fn) => fn({ wsId: j.wsId, sent: data.sent, emails: data.emails })); }
    } catch (e) { console.warn('alert check failed', e); }
  }
  if (any) await reload('alert_log');
}
export async function saveAlertSettings(wsId, { emails, warn_pct, enabled }) {
  const list = [...new Set(String(emails || '').split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))];
  const bad = list.filter((e) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)); if (bad.length) throw new Error('Not a valid email: ' + bad.join(', '));
  if (list.length > 5) throw new Error('Up to 5 email addresses per profile.');
  const row = { workspace_id: wsId, emails: list, warn_pct: Number(warn_pct) || 80, enabled: !!enabled, updated_at: new Date().toISOString() };
  check(await sb.from('alert_settings').upsert(row, { onConflict: 'workspace_id' }));
  await reload('alert_settings'); queueAlertCheck(wsId);
}
export async function sendTestAlert(wsId) {
  const now = new Date(); const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const { data, error } = await sb.functions.invoke('budget-alerts', { body: { workspace_id: wsId, month: ym, from: now.toISOString(), to: now.toISOString(), test: true } });
  if (error) { let msg = error.message; try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (_) {} throw new Error(msg); }
  await reload('alert_log'); return data;
}

export async function addTransactions(list) {
  const rows = list.map((t) => { const e = validateTx(t); if (e.length) throw new Error(e.join(' ')); return cleanTx(t); });
  for (let i = 0; i < rows.length; i += 500) check(await sb.from('transactions').upsert(rows.slice(i, i + 500), { onConflict: 'user_id,external_id', ignoreDuplicates: true }).select('id'));
  await reload('transactions'); rows.forEach((r) => queueAlertCheck(r.workspace_id, r.occurred_at));
}
export async function insertTransactions(list) {
  const rows = list.map((t) => { const e = validateTx(t); if (e.length) throw new Error(e.join(' ')); return cleanTx(t); });
  for (let i = 0; i < rows.length; i += 500) check(await sb.from('transactions').insert(rows.slice(i, i + 500)));
  await reload('transactions'); rows.forEach((r) => queueAlertCheck(r.workspace_id, r.occurred_at));
}
export async function updateTransaction(id, t) {
  const e = validateTx(t); if (e.length) throw new Error(e.join(' '));
  const row = cleanTx(t); delete row.source;
  check(await sb.from('transactions').update(row).eq('id', id)); await reload('transactions'); queueAlertCheck(row.workspace_id, row.occurred_at);
}
// ---------------- Payment proof (files on an expense) ----------------
export const PROOF_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/gif', 'application/pdf'];
export const PROOF_MAX = 10 * 1024 * 1024;
const txById = (id) => state.txs.find((t) => t.id === id);
async function setAttachments(id, list) {
  check(await sb.from('transactions').update({ attachments: list }).eq('id', id));
  const t = txById(id); if (t) t.attachments = list; emit();
}
/** Upload one file (photo or PDF) as payment proof for an entry you own. */
export async function addProof(txId, file) {
  const t = txById(txId); if (!t) throw new Error('Entry not found.');
  const type = file.type || (/\.pdf$/i.test(file.name) ? 'application/pdf' : '');
  if (!PROOF_TYPES.includes(type)) throw new Error(`${file.name}: only photos (JPG, PNG, WEBP, HEIC) and PDF files can be added.`);
  if (file.size > PROOF_MAX) throw new Error(`${file.name} is larger than 10 MB.`);
  const safe = file.name.normalize('NFKD').replace(/[^\w.\-]+/g, '_').slice(-80) || 'file';
  const path = `${state.user.id}/${txId}/${Date.now()}-${safe}`;
  const up = await sb.storage.from('proofs').upload(path, file, { contentType: type, upsert: false });
  if (up.error) throw new Error(up.error.message || 'Upload failed.');
  const list = [...(t.attachments || []), { path, name: file.name.slice(0, 120), type, size: file.size, at: new Date().toISOString() }];
  try { await setAttachments(txId, list); } catch (e) { await sb.storage.from('proofs').remove([path]); throw e; }
}
export async function removeProof(txId, path) {
  const t = txById(txId); if (!t) return;
  await setAttachments(txId, (t.attachments || []).filter((a) => a.path !== path));
  await sb.storage.from('proofs').remove([path]);
}
/** A private link to view a proof file, valid for 10 minutes. */
export async function proofUrl(path) {
  const { data, error } = await sb.storage.from('proofs').createSignedUrl(path, 600);
  if (error || !data?.signedUrl) throw new Error(error?.message || 'Could not open the file.'); return data.signedUrl;
}
export async function deleteTransaction(id) { check(await sb.from('transactions').delete().eq('id', id)); await reload('transactions'); }
export async function restoreTransaction(t) {
  const { id, user_id, created_at, updated_at, income_source_name, ...rest } = t;
  check(await sb.from('transactions').insert({ ...rest })); await reload('transactions');
}

// ---------------- Categories & sources ----------------
export async function addCategory(name, kind = 'expense', color = null) {
  name = String(name || '').trim(); if (!name) throw new Error('Name is required.');
  const row = check(await sb.from('categories').insert({ name, kind, color, sort_order: 200 }).select().single());
  await reload('categories'); return row;
}
export async function renameCategory(id, name) { name = String(name || '').trim(); if (!name) throw new Error('Name is required.'); check(await sb.from('categories').update({ name }).eq('id', id)); await reload('categories'); }
export async function deleteCategory(id) { check(await sb.from('categories').delete().eq('id', id)); await reload('categories', 'transactions', 'budgets'); }
export async function addSource(name) {
  name = String(name || '').trim(); if (!name) throw new Error('Name is required.');
  const existing = state.sources.find((s) => s.name.toLowerCase() === name.toLowerCase()); if (existing) return existing;
  const row = check(await sb.from('income_sources').insert({ name }).select().single()); await reload('income_sources'); return row;
}
export async function deleteSource(id) { check(await sb.from('income_sources').delete().eq('id', id)); await reload('income_sources', 'transactions'); }
export function findCategory(name, kind) {
  if (!name) return null; const n = String(name).toLowerCase().trim();
  const list = state.cats.filter((c) => !kind || c.kind === kind);
  return list.find((c) => c.name.toLowerCase() === n) || list.find((c) => c.name.toLowerCase().includes(n) || n.includes(c.name.toLowerCase())) || null;
}

// ---------------- Investments ----------------
export async function addInvestment(inv) {
  if (!inv.name || !String(inv.name).trim()) throw new Error('Name is required.');
  const row = check(await sb.from('investments').insert({
    workspace_id: writeWs(inv.workspace_id), name: String(inv.name).trim().slice(0, 100), asset_type: inv.asset_type, symbol: inv.symbol || null,
    tracking: inv.tracking, notes: inv.notes || null,
  }).select().single());
  await reload('investments'); return row;
}
export async function updateInvestment(id, patch) { check(await sb.from('investments').update(patch).eq('id', id)); await reload('investments'); }
export async function deleteInvestment(id) { check(await sb.from('investments').delete().eq('id', id)); await reload('investments', 'investment_transactions', 'investment_prices'); }
export async function addInvestmentTx(t) {
  const amount = Number(t.amount), fees = Number(t.fees || 0);
  if (!isFinite(amount) || amount < 0) throw new Error('Amount must be 0 or more.');
  if (!isFinite(fees) || fees < 0) throw new Error('Fees must be 0 or more.');
  if ((t.kind === 'buy' || t.kind === 'sell') && !(Number(t.quantity) > 0)) throw new Error('Quantity must be greater than 0.');
  if (t.kind === 'sell') {
    const held = state.invTxs.filter((x) => x.investment_id === t.investment_id).reduce((q, x) => q + (x.kind === 'buy' ? +x.quantity : x.kind === 'sell' ? -x.quantity : 0), 0);
    if (Number(t.quantity) > held + 1e-9) throw new Error(`You only hold ${held} units.`);
  }
  check(await sb.from('investment_transactions').insert({
    investment_id: t.investment_id, kind: t.kind, occurred_at: new Date(t.occurred_at).toISOString(),
    quantity: t.quantity ? Number(t.quantity) : null, price: t.price !== '' && t.price != null ? Number(t.price) : null,
    amount: Math.round(amount * 100) / 100, fees: Math.round(fees * 100) / 100, affects_balance: t.affects_balance !== false, notes: t.notes || null,
  }));
  await reload('investment_transactions');
}
export async function deleteInvestmentTx(id) { check(await sb.from('investment_transactions').delete().eq('id', id)); await reload('investment_transactions'); }
export async function setInvestmentPrice(inv, { price, value }) {
  const now = new Date().toISOString();
  if (inv.tracking === 'units') { if (!(Number(price) >= 0)) throw new Error('Enter a valid price.'); }
  else if (!(Number(value) >= 0)) throw new Error('Enter a valid value.');
  const patch = inv.tracking === 'units' ? { current_price: Number(price) } : { current_value: Math.round(Number(value) * 100) / 100 };
  check(await sb.from('investments').update({ ...patch, price_source: 'manual', price_updated_at: now }).eq('id', inv.id));
  check(await sb.from('investment_prices').insert({ investment_id: inv.id, price: patch.current_price ?? null, value: patch.current_value ?? null, source: 'manual', recorded_at: now }));
  await reload('investments', 'investment_prices');
}

// ---------------- Budgets & goals ----------------
export async function setBudget({ kind, category_id = null, month = null, amount, workspace_id }) {
  workspace_id = writeWs(workspace_id);
  let q = sb.from('budgets').delete().eq('kind', kind).eq('workspace_id', workspace_id);
  q = category_id ? q.eq('category_id', category_id) : q.is('category_id', null);
  q = month ? q.eq('month', month) : q.is('month', null);
  check(await q);
  if (amount != null && amount !== '' && Number(amount) > 0) queueAlertCheck(workspace_id); check(await sb.from('budgets').insert({ workspace_id, kind, category_id, month, amount: Math.round(Number(amount) * 100) / 100 }));
  await reload('budgets');
}
export async function deleteBudget(id) { check(await sb.from('budgets').delete().eq('id', id)); await reload('budgets'); }
export async function saveGoal(g) {
  const row = { workspace_id: writeWs(g.workspace_id), name: String(g.name || '').trim(), target_amount: Number(g.target_amount), saved_amount: Number(g.saved_amount || 0), target_date: g.target_date || null };
  if (!row.name) throw new Error('Name is required.'); if (!(row.target_amount > 0)) throw new Error('Target must be greater than 0.');
  if (g.id) check(await sb.from('financial_goals').update(row).eq('id', g.id)); else check(await sb.from('financial_goals').insert(row));
  await reload('financial_goals');
}
export async function deleteGoal(id) { check(await sb.from('financial_goals').delete().eq('id', id)); await reload('financial_goals'); }

// ---------------- Recurring ----------------
export async function saveRecurring(r) {
  const row = {
    workspace_id: writeWs(r.workspace_id), description: String(r.description || '').trim(), amount: Number(r.amount), type: r.type, category_id: r.category_id || null,
    payment_method: r.payment_method || null, frequency: r.frequency, next_date: r.next_date, end_date: r.end_date || null, active: r.active !== false,
  };
  if (!row.description) throw new Error('Description is required.'); if (!(row.amount > 0)) throw new Error('Amount must be greater than 0.');
  if (!row.next_date) throw new Error('Choose the next date.');
  if (r.id) check(await sb.from('recurring_transactions').update(row).eq('id', r.id)); else check(await sb.from('recurring_transactions').insert(row));
  const { error } = await sb.rpc('process_recurring'); if (error) console.warn(error);
  await reload('recurring_transactions', 'transactions');
}
export async function deleteRecurring(id) { check(await sb.from('recurring_transactions').delete().eq('id', id)); await reload('recurring_transactions'); }

// ---------------- Profile ----------------
export async function updateProfile(patch) { check(await sb.from('profiles').update(patch).eq('id', state.user.id)); await reload('profiles'); }

// ---------------- Imports ----------------
export async function createImport(kind, fileName, count, workspace_id) {
  let src = state.dataSources.find((d) => d.kind === kind);
  if (!src) { src = check(await sb.from('data_sources').insert({ kind, name: kind === 'csv' ? 'CSV import' : kind === 'bank_statement' ? 'Bank statement import' : 'Imported from old version' }).select().single()); }
  const batch = check(await sb.from('import_batches').insert({ workspace_id: writeWs(workspace_id), source_id: src.id, file_name: fileName, row_count: count }).select().single());
  check(await sb.from('data_sources').update({ last_sync_at: new Date().toISOString() }).eq('id', src.id));
  return batch;
}
export async function finishImport() { await reload('data_sources', 'import_batches', 'transactions'); }
export async function undoImport(batchId) { check(await sb.from('import_batches').delete().eq('id', batchId)); await reload('import_batches', 'transactions'); }

export async function deleteAllMyData() {
  for (const t of ['transactions', 'investment_transactions', 'investment_prices', 'investments', 'budgets', 'financial_goals', 'recurring_transactions', 'import_batches']) {
    check(await sb.from(t).delete().eq('user_id', state.user.id));
  }
  await updateProfile({ opening_balance: 0, opening_savings: 0 });
  await loadAll();
}
