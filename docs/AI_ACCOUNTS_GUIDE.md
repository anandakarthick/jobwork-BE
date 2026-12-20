# AI accounts guide: Claude and ChatGPT (OpenAI)

How to create the API account, create the API key, add credit (recharge), and connect it to Jobwork.

> **Important**
> - The **API account is separate from the chat apps.** A *Claude Pro* or *ChatGPT Plus* subscription
>   does **not** give API credit, and API credit cannot be used in those apps.
> - The API is **prepaid**: you buy credit first, and every quote, chat message and training uses some.
> - **Use Claude for Jobwork.** The recommended quote engine ("Claude knowledge") works only with Claude.
>   OpenAI works only with the older "Parsed price list" engine.
> - The websites change their menus from time to time. If a button has moved, look for
>   **"Billing"** and **"API keys"** in the settings.

---

## Part A: Claude (Anthropic)

Website: https://console.anthropic.com (the Claude developer console)

### A1. Create the account
1. Open https://console.anthropic.com and click **Sign up**.
2. Sign up with an **email** or a **Google account**. Use a company email that more than one person can
   reach (e.g. accounts@yourcompany.com), so the account is not lost when someone leaves.
3. Open the email from Anthropic and click the link (or type the code) to confirm.
4. Enter your name, then the **organisation name** (your company name). The country and the purpose
   ("building with the API") may be asked.
5. You are now in the console. It has no credit yet: do A2 before anything else.

### A2. Add credit (recharge)
1. In the console click **Settings → Billing** (also called *Plans & Billing*).
2. First time only: **Add payment method** → card number, expiry, CVV, and the billing address
   (company name and GST number can be added for the invoice).
3. Click **Buy credits** (or *Add funds*). Enter the amount in **US dollars**. The minimum is about $5.
   Tip: start with $20–$50. One quote costs roughly $0.50–$2 depending on the BOQ and the model.
4. Pay. The credit shows on the Billing page within a minute.
5. **Auto-reload (recommended):** on the same page turn on *Auto-reload*, e.g. "when the balance is below
   $10, add $25". Then quotes never stop halfway because the credit ran out.
6. Invoices and receipts: Settings → Billing → *Invoice history*.

**Payment declined?** (common with Indian cards)
- Turn on **international / online (e-commerce) transactions** for the card in your bank app.
- The bank may add GST / foreign-currency charges; that is normal.
- Try a different card (credit cards usually work better than debit cards).

### A3. Create the API key
1. Click **Settings → API Keys** → **Create Key**.
2. Name: `Jobwork`. Workspace: **Default** (or the workspace you use for Jobwork).
3. Click **Create**, then **Copy**. The key starts with `sk-ant-…`.
4. **The key is shown only once.** Paste it somewhere safe right away (a password manager).
   If it is lost, delete it and create a new one.

### A4. Find the Workspace ID
1. Click **Settings → Workspaces**.
2. Open the workspace the key belongs to (usually *Default*) and copy its **ID**. It starts with `wrkspc_…`.
   Jobwork needs it to upload (train) the price lists.

### A5. Connect it to Jobwork
1. Log in to Jobwork as admin → **Settings → API Keys**.
2. Provider: **Claude**. Model: e.g. `claude-sonnet-5-5` (cheaper) or `claude-opus-5-5` (strongest).
3. Paste the **API key** and the **Workspace ID**.
4. Quote engine: **Claude knowledge**. Enter the **Credit balance** you bought. **Save**.
5. **New key or new workspace? Train again:** files trained with the old key cannot be read by the new
   one. Open **Brands → each brand → price lists → Train again** (and the rules).
6. Test: make one small quote in **Get Quote**.

### A6. Other useful things
- **Check spending:** console → **Usage** and **Cost** (per day, per model, per key).
- **Spend limit:** Settings → **Limits** shows your monthly limit and rate limits. The limits go up
  automatically as you spend more over time (usage tiers).
- **Add team members:** Settings → **Members** → *Invite*, give them the role they need
  (e.g. *Developer* to create keys, *Billing* to recharge).
- **Rotate / delete a key:** Settings → API Keys → the key → **Delete**. Do this at once if a key
  is shared by mistake, then create a new one and paste it in Jobwork.
- **Prices per model:** https://www.anthropic.com/pricing (scroll to *API*).

---

## Part B: ChatGPT (OpenAI)

Website: https://platform.openai.com (the OpenAI developer platform, **not** chatgpt.com)

### B1. Create the account
1. Open https://platform.openai.com and click **Sign up** (or *Log in*: an existing ChatGPT login
   works here too).
2. Sign up with email, Google, Microsoft or Apple. Confirm the email.
3. If asked, verify the **phone number** (OTP by SMS).
4. Enter the **organisation name** (your company). A default **project** is created.

### B2. Add credit (recharge)
1. Open **Settings (gear icon) → Billing**: https://platform.openai.com/settings/organization/billing
2. First time only: **Add payment details** → choose *Company* or *Individual* → card and billing address.
3. Click **Add to credit balance**, enter the amount in **US dollars** (minimum $5) and pay.
4. **Auto recharge (optional):** turn it on and set "when the balance goes below $X, add $Y".
5. **Limits:** Settings → **Limits** → set a *monthly budget* so you get an email / stop at that amount.
6. Invoices: Billing → **Billing history**.

The same card tips as for Claude apply (international transactions on, credit card preferred).

### B3. Create the API key
1. Open https://platform.openai.com/api-keys → **Create new secret key**.
2. Owned by: **You** (or a service account). Name: `Jobwork`. Project: **Default project**.
   Permissions: **All**.
3. Click **Create secret key**, then **Copy**. The key starts with `sk-…`.
4. **The key is shown only once.** Keep it safe; if lost, delete it and create a new one.

### B4. Connect it to Jobwork
1. Jobwork → **Settings → API Keys**.
2. Provider: **OpenAI**. Choose the model, paste the key.
3. Quote engine: **Parsed price list** (Claude knowledge does not work with OpenAI). **Save**.
4. Test with one small quote.

### B5. Other useful things
- **Check spending:** platform → **Usage**.
- **Add team members:** Settings → **Members** (or *People*) → *Invite*.
- **Rotate / delete a key:** API keys page → the key → **Revoke**.
- **Prices per model:** https://openai.com/api/pricing

---

## Part C: Common errors in Jobwork

| Error | Meaning | Fix |
|---|---|---|
| `credit balance is too low` / `insufficient_quota` | No credit left | Recharge (A2 / B2) |
| `invalid x-api-key` / `401` / `Incorrect API key` | Key wrong, deleted or mistyped | Create a new key, paste it again, Save |
| `must include the anthropic-workspace-id header` | Workspace ID missing | Fill in the Workspace ID (A4) |
| `file not found` / `404` while quoting | Files were trained with another key | Brands → Train again (A5 step 5) |
| `429` / `rate limit` | Too many requests at once | Wait a minute and try again; limits rise with spend |
| `overloaded` / `529` | The AI service is busy | Try again in a few minutes |

## Part D: Keep the keys safe
- Never send the key by WhatsApp / email in plain text, and never put it in the GitHub repositories.
- Anyone with the key can spend your credit.
- If you think a key leaked: delete it in the console at once and create a new one.
