// UI helpers: icons, modals, toasts, charts, small form utilities.
import { esc, money } from './fmt.js';

const P = {
  clip: '<path d="m21 11-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l8.6-8.6a3.7 3.7 0 0 1 5.2 5.2l-8.6 8.6a1.8 1.8 0 0 1-2.6-2.6L15.5 7"/>',
  overview: '<path d="M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z"/>',
  transactions: '<path d="M7 7h13M7 7l3-3M7 7l3 3M17 17H4m13 0-3-3m3 3-3 3"/>',
  income: '<path d="M12 19V5m0 0-6 6m6-6 6 6"/>',
  expenses: '<path d="M12 5v14m0 0 6-6m-6 6-6-6"/>',
  investments: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>',
  budgets: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>',
  assistant: '<path d="M12 3l1.8 4.6L18 9.4l-4.2 1.8L12 16l-1.8-4.8L6 9.4l4.2-1.8z"/><path d="M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
  reports: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  wallet: '<path d="M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M3 7V6a2 2 0 0 1 2-2h11v3M16 13.5h2"/>',
  piggy: '<path d="M5 11a7 7 0 0 1 12.5-4.3L20 6v4l1 1v3l-2 1-1 3h-3v-2h-4v2H8l-1-3c-1.2-1-2-2.4-2-4z"/><circle cx="15" cy="10" r=".6"/>',
  profit: '<path d="M4 20V10m6 10V4m6 16v-7m6 7H2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4m11.4-11.4 1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  send: '<path d="M5 12h14M13 6l6 6-6 6"/>', download: '<path d="M12 3v12m0 0-5-5m5 5 5-5M4 21h16"/>', upload: '<path d="M12 21V9m0 0-5 5m5-5 5 5M4 3h16"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>', trash: '<path d="M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  logout: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>', sparkle: '<path d="M12 3l1.8 4.6L18 9.4l-4.2 1.8L12 16l-1.8-4.8L6 9.4l4.2-1.8z"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4m8-4v4"/>', check: '<path d="M5 12l5 5L20 7"/>',
  repeat: '<path d="M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3"/>', print: '<path d="M6 9V3h12v6M6 18H4v-7h16v7h-2M8 14h8v7H8z"/>',
};
export const icon = (n) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || ''}</svg>`;

// ---------- toast ----------
export function toast(msg, opts = {}) {
  const el = document.createElement('div'); el.className = 'toast' + (opts.error ? ' err' : '');
  el.innerHTML = `<span>${esc(msg)}</span>`;
  if (opts.action) { const b = document.createElement('button'); b.textContent = opts.action.label; b.onclick = () => { el.remove(); opts.action.run(); }; el.appendChild(b); }
  const box = document.getElementById('toasts'); while (box.children.length >= 1) box.firstChild.remove(); // only the latest message
  box.appendChild(el);
  setTimeout(() => el.remove(), opts.ms || (opts.action ? 7000 : opts.error ? 6000 : 2600));
}
export const toastError = (e) => toast(e?.message || String(e), { error: true });

// ---------- modal ----------
export function modal({ title, body, foot = '', wide = false, onMount }) {
  const ov = document.createElement('div'); ov.className = 'overlay'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
  ov.innerHTML = `<div class="modal ${wide ? 'wide' : ''}"><div class="modal-head"><h2>${esc(title)}</h2><button class="icon-btn" data-close aria-label="Close">${icon('x')}</button></div><div class="modal-body">${body}</div>${foot ? `<div class="modal-foot">${foot}</div>` : ''}</div>`;
  const prev = document.activeElement;
  const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); prev && prev.focus && prev.focus(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  ov.addEventListener('mousedown', (e) => { if (e.target === ov) close(); });
  ov.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  document.addEventListener('keydown', onKey);
  document.body.appendChild(ov);
  const first = ov.querySelector('input,select,textarea,button:not([data-close])'); if (first) setTimeout(() => first.focus(), 30);
  onMount && onMount(ov, close);
  return { el: ov, close };
}
export function confirmDialog(title, text, okLabel = 'Delete', danger = true) {
  return new Promise((res) => {
    const m = modal({ title, body: `<p style="margin:0">${esc(text)}</p>`, foot: `<button class="btn" data-close>Cancel</button><button class="btn ${danger ? 'dark' : 'primary'}" data-ok>${esc(okLabel)}</button>`,
      onMount: (ov, close) => { ov.querySelector('[data-ok]').onclick = () => { close(); res(true); }; ov.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => res(false))); } });
    return m;
  });
}
/** Wrap an async button handler: disables the button, shows errors. */
export async function busy(btn, fn) {
  if (btn) { btn.disabled = true; btn.dataset.label = btn.innerHTML; btn.innerHTML = '<span class="spinner" style="width:16px;height:16px;border-width:2px"></span>'; }
  try { return await fn(); } catch (e) { toastError(e); throw e; }
  finally { if (btn && btn.isConnected) { btn.disabled = false; btn.innerHTML = btn.dataset.label; } }
}
export const formData = (form) => Object.fromEntries(new FormData(form).entries());

// ---------- charts ----------
const charts = new Map();
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
export function destroyCharts() { charts.forEach((c) => c.destroy()); charts.clear(); }
export function chart(id, config) {
  const el = document.getElementById(id); if (!el || !window.Chart) return null;
  if (charts.has(id)) charts.get(id).destroy();
  const ink = css('--mute'), line = css('--line');
  const Chart = window.Chart;
  Chart.defaults.font.family = 'Inter, system-ui, sans-serif'; Chart.defaults.color = ink;
  const isMoney = config.money !== false;
  const base = {
    responsive: true, maintainAspectRatio: false, animation: { duration: 450 },
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { position: 'bottom', labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, pointStyle: 'rectRounded', padding: 14 } },
      tooltip: { backgroundColor: css('--ink'), titleColor: css('--surface'), bodyColor: css('--surface'), padding: 10, cornerRadius: 8,
        callbacks: isMoney ? { label: (c) => `${c.dataset.label || c.label}: ${money(c.parsed.y ?? c.parsed)}` } : {} },
    },
    scales: config.type === 'doughnut' ? undefined : {
      x: { grid: { display: false }, border: { color: line }, ticks: { maxRotation: 0, autoSkipPadding: 12 } },
      y: { grid: { color: line }, border: { display: false }, ticks: isMoney ? { callback: (v) => money(v, { short: true }) } : {}, beginAtZero: true },
    },
  };
  if (config.type === 'doughnut') { base.cutout = '68%'; base.interaction = undefined; base.plugins.tooltip.callbacks = { label: (c) => `${c.label}: ${money(c.parsed)}` }; }
  const opts = deepMerge(base, config.options || {});
  const c = new Chart(el, { type: config.type, data: config.data, options: opts });
  charts.set(id, c); return c;
}
function deepMerge(a, b) { for (const k of Object.keys(b)) { if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object') deepMerge(a[k], b[k]); else a[k] = b[k]; } return a; }
export const C = { pos: () => css('--pos'), neg: () => css('--neg'), brand: () => css('--brand'), ink: () => css('--ink'), mute: () => css('--mute'), line: () => css('--line') };
export const PALETTE = ['#00a862', '#2563eb', '#f97316', '#db2777', '#7c3aed', '#0ea5e9', '#eab308', '#ef4444', '#14b8a6', '#64748b', '#a3a3a3', '#16a34a'];

// ---------- downloads ----------
export function download(name, text, type = 'text/csv;charset=utf-8') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + text], { type })); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
export const csvCell = (v) => { const s = String(v ?? ''); return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export const toCSV = (rows) => rows.map((r) => r.map(csvCell).join(';')).join('\r\n');
