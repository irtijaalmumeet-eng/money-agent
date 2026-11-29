# My Money Agent

A private money tracker with an AI assistant. Log expenses and income in plain words, scan receipts, set budgets and get advice.

## Privacy
- Your entries are stored **only in your own browser** (localStorage). Nothing is sent to this site or to GitHub.
- The AI features call Anthropic directly from your browser using **your own API key**, which is also stored only in your browser.
- Optional PIN lock in Settings. It stops casual access on your device but does not encrypt the data.
- Use **Settings → Download backup** regularly, and **Restore backup** to move to another device.

## AI setup
1. Create an API key at https://console.anthropic.com (API keys).
2. Open the site → gear icon → paste the key → Save.

Without a key the app still works in simple mode (manual entries and basic parsing).

## Install as an app
Open the site on your phone → browser menu → **Add to Home Screen**.

## Hosting
Static files only. Served by GitHub Pages from the `main` branch root.
