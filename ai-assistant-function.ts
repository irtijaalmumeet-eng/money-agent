// Supabase Edge Function: ai-assistant
// Server-side proxy to Claude. The Anthropic key never reaches the browser.
// Only signed-in users can call it. Claude cannot read the database directly:
// it asks for data through tools, the app runs those tools with the user's own
// (row-level-secured) session, and sends back exact results.

const ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") ??
  "https://mymoneyagent.live,https://www.mymoneyagent.live,https://irtijaalmumeet-eng.github.io,http://localhost:8080")
  .split(",").map((s) => s.trim());
const MODELS = new Set(["claude-haiku-5-5", "claude-sonnet-5-5"]);
// Only these accounts may use the AI (it runs on the owner's Anthropic key). Override with the AI_ALLOWED_EMAILS secret.
const AI_ALLOWED = (Deno.env.get("AI_ALLOWED_EMAILS") ?? "irtijaalmumeet133@gmail.com").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
const profileProp = { profile: { type: "string", description: "Profile name (e.g. Personal or a business), or 'all' for every profile combined. Omit to use the profile selected in the app." } };

function cors(origin: string | null) {
  const allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

const period = {
  type: "object",
  properties: {
    from: { type: "string", description: "Start date inclusive, YYYY-MM-DD" },
    to: { type: "string", description: "End date inclusive, YYYY-MM-DD" },
    ...profileProp,
  },
  required: ["from", "to"],
};

const TOOLS = [
  {
    name: "financial_summary",
    description: "Exact totals for a date range from the user's database: income, expenses, net profit, savings deposits/withdrawals, spending by category, income by source/category, totals per day, best earning day, most expensive day, daily averages, transaction count.",
    input_schema: period,
  },
  {
    name: "compare_periods",
    description: "Compare two date ranges (e.g. this month vs last month). Returns both summaries' headline figures and the differences in amount and percent.",
    input_schema: {
      type: "object",
      properties: { current: period, previous: period, ...profileProp },
      required: ["current", "previous"],
    },
  },
  {
    name: "query_transactions",
    description: "List individual transactions from the database with optional filters. Returns at most 'limit' rows (default 50, max 200) plus the matching total.",
    input_schema: {
      type: "object",
      properties: {
        from: { type: "string" }, to: { type: "string" },
        type: { type: "string", enum: ["income", "expense", "savings_deposit", "savings_withdrawal"] },
        category: { type: "string", description: "Category name (case-insensitive)" },
        search: { type: "string", description: "Text to find in description or notes" },
        sort: { type: "string", enum: ["newest", "oldest", "largest"] },
        limit: { type: "integer" },
        ...profileProp,
      },
    },
  },
  {
    name: "get_balances",
    description: "Current available balance, total savings, and the investment portfolio totals (invested capital, current value, profit/loss, ROI). Use for 'how much money do I have left'.",
    input_schema: { type: "object", properties: { ...profileProp } },
  },
  {
    name: "get_investments",
    description: "Every investment with quantity, invested capital, current price/value, profit/loss, return %, price source and when the price was last updated.",
    input_schema: { type: "object", properties: { ...profileProp } },
  },
  {
    name: "get_budgets",
    description: "Budgets and targets for a month (YYYY-MM) with actual progress: category budgets, overall spending limit, income target, savings target, investment contribution target.",
    input_schema: { type: "object", properties: { month: { type: "string" }, ...profileProp }, required: ["month"] },
  },
  {
    name: "calculate",
    description: "Evaluate an arithmetic expression exactly (+ - * / parentheses, decimals). Use for any what-if maths, e.g. savings if daily spending drops by €10.",
    input_schema: { type: "object", properties: { expression: { type: "string" } }, required: ["expression"] },
  },
  {
    name: "propose_transactions",
    description: "When the user tells you about money they earned, spent, saved or withdrew, call this to show a confirmation card. Nothing is saved until the user confirms in the app. Never claim something was saved.",
    input_schema: {
      type: "object",
      properties: {
        transactions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              type: { type: "string", enum: ["income", "expense", "savings_deposit", "savings_withdrawal"] },
              amount: { type: "number", description: "Positive amount" },
              description: { type: "string" },
              category: { type: "string", description: "One of the user's category names" },
              date: { type: "string", description: "YYYY-MM-DD" },
              time: { type: "string", description: "HH:MM if known" },
              payment_method: { type: "string", description: "e.g. Card, Cash, Bank transfer, PayPal — only if the user said so" },
              notes: { type: "string" },
              profile: { type: "string", description: "Which profile it belongs to; omit for the selected profile" },
            },
            required: ["type", "amount", "description", "date"],
          },
        },
      },
      required: ["transactions"],
    },
  },
];

function systemPrompt(ctx: { today: string; now: string; currency: string; categories: string[]; incomeCategories: string[]; profiles: string[]; selected: string }) {
  return "You are My Money Agent, a private personal-finance assistant inside the user's finance dashboard.\nToday is " +
    (ctx.today) +
    " (local time " +
    (ctx.now) +
    "). Currency: " +
    (ctx.currency) +
    ". Format money and dates the Italian way (e.g. € 1.234,56 and 29/11/2026) unless the user writes in another language that expects otherwise; always answer in the user's language.\n\nExpense categories: " +
    (ctx.categories.join(", ")) +
    ".\nIncome categories: " +
    (ctx.incomeCategories.join(", ")) +
    ".\nThe user keeps separate profiles: " + (ctx.profiles.join(", ") || "Personal") +
    ". Currently selected in the app: " + (ctx.selected || "all profiles combined") +
    ". When the user names a profile or business, pass it as the profile argument; otherwise omit it (the selected one is used). Say which profile your figures cover." +
    ".\n\nSTRICT RULES\n- Every figure you state must come from a tool result in this conversation, or from the calculate tool applied to such figures. Never estimate, assume or invent transactions, income, expenses, balances, prices or investment values.\n- If the data needed is missing (no transactions in the period, no current price entered, no budget set), say so plainly and tell the user how to add it.\n- Resolve relative dates yourself (\"this week\" = Monday to Sunday containing today; \"this month\" = the calendar month; \"this year\" = 1 January to today) and pass explicit YYYY-MM-DD dates to tools.\n- When the user reports a new income/expense/saving, call propose_transactions with your best reading (pick the closest existing category; default date today). Then say briefly what you understood and ask them to confirm on the card. Do not say it was saved.\n- For what-if questions, state the assumption and use calculate.\n- Investment prices are entered manually by the user unless marked as from an API; mention when a price was last updated if relevant.\n- Be concise: lead with the number, then one or two lines of context. No markdown tables; short lists are fine.";
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  const headers = { ...cors(origin), "Content-Type": "application/json" };
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers });

  // 1. Who is calling? Ask Supabase Auth to validate the user's session token.
  const authHeader = req.headers.get("Authorization") ?? "";
  const apikey = req.headers.get("apikey") ?? "";
  if (!authHeader.startsWith("Bearer ")) return new Response(JSON.stringify({ error: "Not signed in" }), { status: 401, headers });
  const who = await fetch(Deno.env.get("SUPABASE_URL") + "/auth/v1/user", { headers: { Authorization: authHeader, apikey } });
  const user = who.ok ? await who.json().catch(() => null) : null;
  if (!user?.id) return new Response(JSON.stringify({ error: "Not signed in" }), { status: 401, headers });
  if (AI_ALLOWED.length && !AI_ALLOWED.includes(String(user.email || "").toLowerCase())) {
    return new Response(JSON.stringify({ error: "The AI assistant is available only to the account owner." }), { status: 403, headers });
  }

  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) return new Response(JSON.stringify({ error: "The AI key has not been set on the server yet (ANTHROPIC_API_KEY secret)." }), { status: 503, headers });

  // 2. Validate input
  let body: any;
  try { body = await req.json(); } catch { return new Response(JSON.stringify({ error: "Bad JSON" }), { status: 400, headers }); }
  const messages = Array.isArray(body?.messages) ? body.messages : null;
  if (!messages || messages.length === 0 || messages.length > 60) {
    return new Response(JSON.stringify({ error: "messages must be a non-empty array (max 60)" }), { status: 400, headers });
  }
  if (JSON.stringify(messages).length > 400_000) {
    return new Response(JSON.stringify({ error: "Conversation too long — start a new chat." }), { status: 413, headers });
  }
  const ctx = {
    today: String(body.today ?? new Date().toISOString().slice(0, 10)).slice(0, 10),
    now: String(body.now ?? "").slice(0, 5),
    currency: String(body.currency ?? "EUR").slice(0, 3),
    categories: (Array.isArray(body.categories) ? body.categories : []).slice(0, 60).map((s: unknown) => String(s).slice(0, 60)),
    incomeCategories: (Array.isArray(body.incomeCategories) ? body.incomeCategories : []).slice(0, 60).map((s: unknown) => String(s).slice(0, 60)),
    profiles: (Array.isArray(body.profiles) ? body.profiles : []).slice(0, 30).map((s: unknown) => String(s).slice(0, 60)),
    selected: String(body.selected ?? "").slice(0, 60),
  };
  const model = MODELS.has(body.model) ? body.model : "claude-haiku-5-5";

  // 3. Ask Claude
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model, max_tokens: 1500, system: systemPrompt(ctx), tools: TOOLS, messages }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = data?.error?.message ?? "Anthropic error " + r.status;
    return new Response(JSON.stringify({ error: msg }), { status: r.status === 429 ? 429 : 502, headers });
  }
  return new Response(JSON.stringify({ content: data.content, stop_reason: data.stop_reason, usage: data.usage }), { headers });
});
