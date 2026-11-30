// My Money Agent: budget-alerts
// Checks a profile's monthly limits for the signed-in user and emails a warning (at warn_pct %)
// or a "limit reached" alert (100 %). Each alert is sent once per limit per month (alert_log).
// Reads data with the user's own session, so Row Level Security applies. Email goes through Resend.
const ORIGINS = ["https://mymoneyagent.live", "https://www.mymoneyagent.live", "https://irtijaalmumeet-eng.github.io", "http://localhost:8080"];
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const FROM = Deno.env.get("ALERT_FROM") ?? "My Money Agent <alerts@mymoneyagent.live>";

function cors(origin: string | null) {
  return {
    "Access-Control-Allow-Origin": origin && ORIGINS.includes(origin) ? origin : ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[c]);
const fmt = (v: number, cur: string) => { try { return new Intl.NumberFormat("it-IT", { style: "currency", currency: cur, useGrouping: true }).format(v); } catch { return cur + " " + v.toFixed(2); } };

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  const headers = { ...cors(origin), "Content-Type": "application/json" };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  const auth = req.headers.get("Authorization") ?? "";
  const apikey = req.headers.get("apikey") ?? "";
  if (!auth.startsWith("Bearer ")) return reply({ error: "Not signed in" }, 401);
  const who = await fetch(SUPABASE_URL + "/auth/v1/user", { headers: { Authorization: auth, apikey } });
  const user = who.ok ? await who.json().catch(() => null) : null;
  if (!user?.id) return reply({ error: "Not signed in" }, 401);

  // Reads and writes as the user (RLS)
  const db = async (path: string, init: RequestInit = {}) => {
    const r = await fetch(SUPABASE_URL + "/rest/v1/" + path, { ...init, headers: { Authorization: auth, apikey, "Content-Type": "application/json", Prefer: "return=representation", ...(init.headers || {}) } });
    const text = await r.text(); let data: any = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { ok: r.ok, status: r.status, data };
  };

  let body: any; try { body = await req.json(); } catch { return reply({ error: "Bad JSON" }, 400); }
  const wsId = String(body.workspace_id || "");
  const month = String(body.month || "");                // YYYY-MM
  const fromIso = String(body.from || ""), toIso = String(body.to || "");  // month bounds in the user's local time, as ISO
  if (!/^[0-9a-f-]{36}$/.test(wsId) || !/^\d{4}-\d{2}$/.test(month) || isNaN(Date.parse(fromIso)) || isNaN(Date.parse(toIso))) return reply({ error: "Bad input" }, 400);

  const ws = (await db("workspaces?select=id,name,currency,user_id&id=eq." + wsId)).data?.[0];
  if (!ws || ws.user_id !== user.id) return reply({ error: "Profile not found" }, 404);
  const settings = (await db("alert_settings?select=*&workspace_id=eq." + wsId)).data?.[0];
  const emails: string[] = (settings?.emails || []).filter((e: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)).slice(0, 5);
  const resendKey = Deno.env.get("RESEND_API_KEY");

  const send = async (subject: string, html: string) => {
    if (!resendKey) return { ok: false, error: "Email sending is not set up yet (RESEND_API_KEY secret is missing)." };
    const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: "Bearer " + resendKey, "Content-Type": "application/json" }, body: JSON.stringify({ from: FROM, to: emails, subject, html }) });
    const j = await r.json().catch(() => ({}));
    return r.ok ? { ok: true } : { ok: false, error: j?.message || ("Resend error " + r.status) };
  };
  const card = (title: string, color: string, lines: string) =>
    '<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:auto;border:1px solid #e3e8e5;border-radius:14px;overflow:hidden">' +
    '<div style="background:' + color + ';color:#fff;padding:16px 20px;font-size:18px;font-weight:bold">' + title + '</div>' +
    '<div style="padding:18px 20px;color:#0b1410;font-size:15px;line-height:1.5">' + lines +
    '<p style="margin:18px 0 0"><a href="https://mymoneyagent.live/#budgets" style="background:#00a862;color:#04140c;padding:10px 16px;border-radius:10px;text-decoration:none;font-weight:bold">Open My Money Agent</a></p>' +
    '<p style="color:#66736c;font-size:12px;margin-top:18px">You get this because this address was added to email alerts for “' + esc(ws.name) + '”. The profile owner can remove it under Budgets → Email alerts.</p></div></div>';

  // ---- Test email
  if (body.test) {
    if (!emails.length) return reply({ error: "Add at least one email address first." }, 400);
    const log = await db("alert_log", { method: "POST", body: JSON.stringify({ workspace_id: wsId, month: month + "-01", level: "test", label: "Test", emails }) });
    const r = await send("Test alert from My Money Agent — " + ws.name, card("Email alerts are working ✓", "#00a862", "<p>This is a test. You will get an email here when <b>" + esc(ws.name) + "</b> gets close to or goes over a monthly limit.</p>"));
    if (log.ok) await db("alert_log?id=eq." + log.data[0].id, { method: "PATCH", body: JSON.stringify({ status: r.ok ? "sent" : "failed", error: r.ok ? null : r.error }) });
    return r.ok ? reply({ sent: [{ level: "test", emails }] }) : reply({ error: r.error }, 502);
  }

  if (!settings || !settings.enabled || !emails.length) return reply({ sent: [], skipped: "alerts off or no email" });
  const warnPct = Number(settings.warn_pct || 80);

  // ---- Limits for this month (a month-specific budget overrides the every-month one)
  const budgets: any[] = (await db("budgets?select=*&workspace_id=eq." + wsId + "&kind=in.(category,spending_limit)")).data || [];
  const pick = new Map<string, any>();
  for (const b of budgets) if (!b.month) pick.set(b.kind + ":" + (b.category_id || ""), b);
  for (const b of budgets) if (b.month && String(b.month).slice(0, 7) === month) pick.set(b.kind + ":" + (b.category_id || ""), b);
  if (!pick.size) return reply({ sent: [] });

  const txs: any[] = (await db("transactions?select=amount,category_id&type=eq.expense&workspace_id=eq." + wsId + "&occurred_at=gte." + encodeURIComponent(fromIso) + "&occurred_at=lte." + encodeURIComponent(toIso))).data || [];
  const cats: any[] = (await db("categories?select=id,name")).data || [];
  const catName = new Map(cats.map((c) => [c.id, c.name]));
  let total = 0; const byCat = new Map<string, number>();
  for (const t of txs) { const c = Math.round(Number(t.amount) * 100); total += c; byCat.set(t.category_id || "", (byCat.get(t.category_id || "") || 0) + c); }

  const sent: any[] = [];
  for (const b of pick.values()) {
    const limit = Math.round(Number(b.amount) * 100); if (!(limit > 0)) continue;
    const spent = b.kind === "spending_limit" ? total : (byCat.get(b.category_id) || 0);
    const pct = spent / limit * 100;
    const level = pct >= 100 ? "reached" : pct >= warnPct ? "warning" : null;
    if (!level) continue;
    const label = b.kind === "spending_limit" ? "Monthly spending limit" : (catName.get(b.category_id) || "Category budget");
    // Claim the alert first; the unique index makes a second claim fail, so it is never emailed twice
    let claim = await db("alert_log", { method: "POST", body: JSON.stringify({ workspace_id: wsId, budget_id: b.id, month: month + "-01", level, label, spent: spent / 100, limit_amount: limit / 100, emails }) });
    if (!claim.ok) {
      // Already claimed: only retry if the earlier attempt failed (e.g. email was not set up yet)
      const prev = (await db("alert_log?select=id,status&budget_id=eq." + b.id + "&month=eq." + month + "-01&level=eq." + level)).data?.[0];
      if (!prev || prev.status !== "failed") continue;
      claim = { ok: true, status: 200, data: [prev] };
    }
    const reached = level === "reached";
    const subject = (reached ? "🚨 Limit reached: " : "⚠️ Close to limit: ") + ws.name + " · " + label + " — " + Math.round(pct) + "% used";
    const lines = "<p><b>" + esc(ws.name) + "</b> · " + esc(label) + "</p>" +
      "<p style=\"font-size:22px;margin:8px 0\"><b>" + fmt(spent / 100, ws.currency) + "</b> of " + fmt(limit / 100, ws.currency) + " (" + Math.round(pct) + "%)</p>" +
      (reached ? "<p>The limit is reached" + (spent > limit ? ", over by <b>" + fmt((spent - limit) / 100, ws.currency) + "</b>" : "") + ".</p>"
               : "<p>Only <b>" + fmt((limit - spent) / 100, ws.currency) + "</b> left for " + esc(month) + ".</p>");
    const r = await send(subject, card(reached ? "Budget limit reached" : "Budget warning", reached ? "#d93636" : "#d98a00", lines));
    await db("alert_log?id=eq." + claim.data[0].id, { method: "PATCH", body: JSON.stringify({ status: r.ok ? "sent" : "failed", error: r.ok ? null : r.error }) });
    sent.push({ level, label, pct: Math.round(pct), ok: r.ok, error: r.ok ? undefined : r.error });
  }
  return reply({ sent, emails });
});
