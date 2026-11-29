# My Money Agent — AI personal finance dashboard

Live at **https://mymoneyagent.live**

A private finance dashboard: income, expenses, daily spending, savings, investments, budgets, reports and an AI assistant that answers only from your own records.

## Architecture
- **Front end** (this repo, GitHub Pages): plain HTML/CSS/JS modules, Chart.js. No build step.
- **Database + login**: Supabase (Postgres) — `database-schema.sql`, then `migration-002-profiles.sql` and `migration-003-sharing.sql`. Every table has Row Level Security: a signed-in user can only read and change their own rows.
- **AI**: Supabase Edge Function `ai-assistant` — `ai-assistant-function.ts`. Holds the Anthropic key server-side (secret `ANTHROPIC_API_KEY`), checks the user's session, and lets Claude read data **only through tools** (`financial_summary`, `query_transactions`, `get_balances`, …) that the app computes exactly from the user's rows. New transactions proposed by the AI are saved only after the user confirms.

## Files
| File | What it does |
|---|---|
| `finance.js` | All calculations (integer cents): summaries, balances, investments P/L & ROI, budgets, CSV parsing |
| `store.js` | Supabase auth and every database read/write, with validation |
| `ai.js` | AI tool implementations + conversation loop |
| `views.js` | The 9 pages: Overview, Transactions, Income, Expenses, Investments, Budgets, AI Assistant, Reports, Settings |
| `app.js` | Sign-in, navigation, shared transaction form |

## Formulas
- Net profit = income − expenses (month)
- Total savings = opening savings + deposits to savings − withdrawals from savings
- Available balance = opening balance + income − expenses − to savings + from savings − investment purchases + investment sale proceeds
- Investment P/L = current value + money taken out − money put in; Invested capital = put in − taken out; ROI = P/L ÷ money put in × 100
- Investment prices are entered manually and labelled with their date (no invented live prices)

## Profiles & sharing
- Separate **profiles** (Personal + each business). Every record belongs to one profile; the switcher at the top shows one profile or all of them combined. Profiles can be added, renamed and deleted in Settings.
- The **admin** (account owner) can share a profile **view-only** with a partner by email (`migration-003-sharing.sql`). Partners sign up with that email and see only the profiles shared with them; database policies block any write.
- The AI assistant is limited to the admin account (`AI_ALLOWED_EMAILS`).

## Data sources
Manual entry, AI assistant (confirmed), CSV / bank-statement CSV import (with undo and de-duplication), recurring transactions. Direct bank feeds need an authorised open-banking provider and are not connected.
