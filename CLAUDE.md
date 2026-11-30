# Jobwork — project notes for Claude Code

AI switchgear quote generator: a customer's BOQ (Excel/PDF/Word/image) → priced bill of
materials (Switchgear Report-Board Excel) using the brand's **price lists** and **rules**,
then a chat to question or change the quote.

Two repos, cloned side by side (either naming works, `start.bat` detects both):

| Part | Folder | Stack | Port | GitHub |
|---|---|---|---|---|
| Backend | `backend/` or `jobwork-BE/` | Express + TypeScript (tsx watch), Prisma, MySQL (`jobwork_local`) | 4000 | anandakarthick/jobwork-BE (public) |
| Frontend | `frontend/` or `jobwork-FE/` | Vite + React + TS, Redux, Tailwind | 5175 (proxies `/api` → 4000) | anandakarthick/jobwork-FE (public) |

Both repos are **public** — never commit `.env`, API keys, or an unsanitised DB export
(GitHub push protection has already blocked such pushes twice).

## Run

- `start.bat` in the project root (next to the two folders): checks/installs Node, Python +
  OCR libraries, runs `prisma generate`, starts BE and FE in their own windows, waits for the
  backend, opens the app. `stop.bat` stops both. Servers always run in separate windows —
  never as background shell jobs.
- Do **not** restart the backend while a quote or a training job is running (check
  `quotes.status`, `product_documents.ai_status`, `brand_prompts.ai_status` for PROCESSING).
- Backend hot-reloads code (tsx watch). A Prisma schema change needs `npx prisma migrate deploy`
  + `npx prisma generate` + a backend restart.
- Typecheck before committing: `npx tsc --noEmit -p .` in each repo. No ESLint config.
- DB dump for the repo: `backend/db/jobwork_local.sql` = `mysqldump --skip-comments` of
  `jobwork_local` **excluding** `users`, `password_resets`, `llm_settings`, `smtp_settings`
  (`C:\xampp\mysql\bin\mysqldump.exe`). Regenerate it whenever a migration is added. Other
  `db/*.sql` files are git-ignored.
- Seed admin: `admin@jobwork.local / admin123` (`npm run seed`).

## How a quote works (Claude knowledge engine — the default)

`llm_settings.quote_engine` = `claude` (default) | `database` (older parsed-price-list engine).

1. **Training** (manual, per brand): a price-list PDF's complete text is extracted by
   `backend/scripts/pdf_text.py` (PyMuPDF text layer + RapidOCR for image pages/embedded
   images, cached in `<pdf>.ocr-cache.json`) and uploaded as a text file to the **Anthropic
   Files API** (beta `files-api-2025-04-14`, header `anthropic-workspace-id`). The returned
   `file_…` id is stored on `product_documents.ai_file_id` (+ `ai_status`, `ai_file_chars`,
   `ai_pages`). Each **rule** is uploaded the same way → `brand_prompts.ai_file_id`.
   Nothing from the PDF is parsed into tables. Text only — PDFs themselves are not uploaded.
2. **Quote**: one Claude call with the brand's price-list file ids + the selected rules
   (trained → file id, untrained → inline text) + the BOQ text → JSON boards/items
   (`quote.knowledge.ts: generateWithKnowledge`). `verifyAgainstText` then checks every
   catalogue number and price against the transient PDF text; unconfirmed lines get a blank
   code and "manual verification required". Streaming + segment continuation (32k tokens per
   segment) so long answers are never cut off. ~266k input tokens ≈ $1.75 cold / $0.55 cached.
3. **Chat** (`chatWithKnowledge`): returns `{reply, bom|null, fileName}`. Questions leave the
   BOM; changes replace it. The current BOM is sent in the answer field shape (`catalogNo`,
   `listPrice`, …) and alternative names (`modelNo`, `catalogPrice`, `price`, `quantity`,
   `reason`) are accepted when normalising. `regenerate` rebuilds from the same BOQ.
   One Excel per chat (`Customer-BOQ-date-Qnn.xlsx`); New chat starts with nothing selected.
4. **Prompts** live in the `system_prompts` table (seeded from
   `modules/prompts/prompt.defaults.ts`: `quote.extract.system`, `quote.extract.fields`,
   `quote.accessories.system`, `quote.match.system`, `quote.knowledge.system`,
   `quote.knowledge.chat`). There is no prompt-editing page; brand behaviour is driven by the
   brand's rules.

### Page search (PostgreSQL + pgvector) — cost reduction (switched ON by the user 2026-11-12)

Settings → API Keys → "Send only the matching price-list pages" (`llm_settings.page_search`).
Instead of attaching the whole price-list files, a quote sends only the pages it needs;
same prompts, rules, model and `verifyAgainstText` against the complete files.

- **DB**: PostgreSQL 16 on this PC (port 5433, login in `.env`), database
  `jobwork_vectors`, extensions `vector` 0.8.7 (built from source with VS Build Tools,
  copied into `C:\Program Files\PostgreSQL\16`) + `pg_trgm`. `VECTOR_DATABASE_URL` in `.env`;
  unset = feature off. Tables (`src/lib/vector-db.ts`, created on first use):
  `price_documents`, `price_pages`, `price_chunks` (embedding `vector(768)`, HNSW cosine).
- **Embeddings**: local, free — `scripts/embed.py` (fastembed `BAAI/bge-base-en-v1.5`, model
  cached in `backend/.cache/fastembed`, git-ignored). `pip install fastembed` (start.bat does it).
- **Indexing** happens inside Train / Train again (after the Files API upload, same OCR text):
  pages split on `[page N]`, ~900-char chunks. ~6 min for a 156-page list on CPU.
  `npx tsx scripts/vectors-index.ts [docId…]` indexes already-trained files. A quote uses page
  search only when every brand file's index matches its current `ai_file_id`; otherwise whole files.
- **Selection** (`modules/vectors/vector.select.ts`): (1) PLAN — Claude reads the OUTLINE
  (one line per catalogue *section* = consecutive pages with the same heading line, built from
  the PDF itself) + rules + BOQ and names the sections (prompt `quote.pages.select`, ~23k tokens,
  cached); (2) SEARCH — every BOQ line and rule line is ranked by pgvector + BM25 (fused), sections
  vote, best ones fill the budget (`PAGE_BUDGET_CHARS` 110k ≈ 66k tokens). The plan also returns
  product phrases ("items") that lead the search. (3) FILL-IN — lines left without a product are
  searched by their own words; pages not yet sent go to Claude with the rules and ONLY those lines
  (prompt `quote.pages.fill`, label `quote:pages-fill`), codes are written into the BOM and verified
  again. (Re-asking for the whole BOM was tried and dropped: output is the costly part.) Pages are
  sent as one cached text block, framed by prompt `quote.pages.note`. Chat: pages printing the
  current BOM's codes + search for the message, fill-in for lines a change left open. Nothing brand-
  or product-specific in code — works for any brand's PDF.
- **Status (2026-11-12): ON, model claude-sonnet-5-5** (both set by the user). History: offline
  coverage of the saved LK quotes' codes 95.7%; paid A/B on BOQ_dz_double (Opus 5.5, before the
  fill-in step) priced 42 → 35 / 27 lines at $1.58 / $0.77; the whole-file engine itself varies run
  to run (quotes 15/16, same BOQ: 39 vs 42 priced). First real use: ABB quote #21 (see 11-12 below).
- **ABB caveat**: every ABB page opens with the same header line ("Electrification products price
  list NN"), so sections never group — the outline has one line per page (404) and the planning call
  is ~96k tokens (~$0.23) instead of ~30k. Grouping by the second line (or skipping a running header
  repeated on most pages) would shrink it — not built.
- **Checks**: `scripts/vectors-eval.ts [budget] [depth] [plan]` = offline coverage of saved quotes'
  codes (free; `plan` = one paid planner call per quote); `scripts/vectors-ab.ts [quoteId…]` =
  paid A/B of page search vs the saved whole-file BOMs.

### Common rule, self-learning, price data, CRM number (since 2026-11-30)

- **Common rule**: one text per brand (`brand_common_rules`, versions in `brand_rule_versions`),
  always applied, sent as TEXT (no rule training, no rule picker). `modules/rules/rule.service.ts`.
- **Self-learning** (`modules/rules/learning.service.ts`, prompt `rules.learn`, switch
  `llm_settings.self_learning`): after each chat change/question and each thumbs up/down
  (`POST /quotes/:id/messages/:messageId/feedback`) one small background AI call → `rule_feedback` +
  `rule_lessons` (wrong_count / correct_count). ACTIVE lessons follow the common rule in every quote,
  most repeated first. Brand page: edit / switch off / delete / add to rule. Regenerations are not reviewed.
- **Price data** (`modules/price-list/price-data.service.ts`, `scripts/price_rows.py`, table
  `price_records`): every price-list PDF, on upload and at boot, local and free. Header-anchored
  extraction (PyMuPDF) checked by a second reader (pdfjs) → VERIFIED / REVIEW / FAILED. A quote
  confirms / fills / corrects prices from VERIFIED rows (`applyPriceData`, after `verifyAgainstText`).
- **CRM opportunity number** (`quotes.crm_opportunity_no`, required for new quotes) replaces the
  customer; `quotes.customer_id` is nullable (old quotes keep theirs). Customers cannot be created.
- `brand_prompts` / `brand_rule_groups` and their endpoints are only an archive now: no quote reads them.

### Rules and rule groups (before 2026-11-30 — archive)

- `brand_rule_groups` (name, sort_order, per brand) → `brand_prompts.group_id`. Rules are
  created **inside a group** on the brand edit page (Add group → Add rule). Older rules with
  `group_id NULL` show under a "No group" card; typing a name there (edit page) or using the
  pencil (view page, `POST /companies/:id/rule-groups`) turns them into a group. Groups can be
  renamed in place (`PATCH /companies/:id/rule-groups/:groupId`).
- `PUT /companies/:id/prompts` saves the whole tree `{groups:[{id?,key,name}],
  prompts:[{id?,name,groupKey|null,content,train}]}` in one transaction; `GET` returns
  `{groups, prompts}`. `GET /companies/prompts?brands=LK` feeds the Get Quote picker (group
  id/name, page order).
- `train` on a rule = **Common** (pre-ticked on Get Quote). Changing a rule's **text** resets
  `ai_status` to NOT_STARTED ("edited — save, then Train again"); moving/renaming does not.
- Get Quote rule picker: brand → group (checkbox ticks the whole group, ▸ folds) → rules.
  The chosen ids are stored in `quotes.prompt_ids`.

## Conventions the user insists on

- **No static product knowledge in code** — no hard-coded series names, word lists or
  examples. Everything comes from the BOQ + the brand's rules + the price list. Fix wrong
  picks by changing rules/prompts, not code.
- **Prompts in the database**, never hard-coded strings.
- **Training is manual** with a confirm dialog (Train / Train again); no auto-train on upload.
- **No `window.alert/confirm/prompt`** — use `confirmDialog` / `alertDialog`
  (`components/ui/Dialog.tsx`, `DialogHost` in `App.tsx`).
- Show real API/provider error text to the user, not "Internal server error".
- Commit and push both repos after each piece of work (`git` prompts are pre-approved);
  revert with revert commits, never force-push.
- Settings → API Keys holds provider, model (dropdown), Anthropic **Workspace ID**
  (`wrkspc_…`, needed for the Files API with an org-wide key), quote engine, credit balance.

## In-app user guide

`frontend/src/pages/UserGuide.tsx`, route `/guide`, linked from the Dashboard hero and the
avatar menu. Update it whenever a menu or the Get Quote flow changes.

## Changelog (2026-10 / 11)

- **10-03** Claude knowledge engine (Files API training, generate/verify/chat), editable
  prompts table, live progress card, OCR training script, modern UI, app dialogs, model
  dropdowns, workspace id setting.
- **10-06 (morning)** Cost-reduction experiment (catalogue index + section pick, 1h cache,
  fast model, auto-train, rate-limit retries, unlimited upload) — **fully reverted the same
  day at the user's request** (code, DB migration and Claude section files). Current engine is
  the full-text one above.
- **10-06** Chat changes no longer blank model numbers (field-name normalisation, BOM sent in
  answer shape). In-app user guide re-created. **Rule groups**: `brand_rule_groups` table,
  group-first rules UI, grouped Get Quote picker, rename / name-the-ungrouped endpoints.
  Sanitized dump refreshed. `.gitignore`: `db/*.sql` except `db/jobwork_local.sql`, `*.zip`.
- **10-22** Training emails (`modules/email/training.emails.ts`): STARTED / COMPLETED / FAILED (and
  "completed with a warning" when only the pgvector index failed) to the user who clicked Train
  (fallback: the uploader; after a restart `failInterruptedClaudeTraining` mails the uploader). Letter-pad
  layout, logged in `email_logs`, best-effort (SMTP unset = console warning only). `renderTrainingEmail()`
  for previews. Rule training sends no email. Recipients/events: Settings → Notifications (`notification_settings` singleton, `GET/PUT /settings/notifications`, `POST .../test-training` sends a sample). Fixed address list + "also the user who clicked Train"; per-event switches; master switch.
- **10-22** Page search (PostgreSQL 16 + pgvector, local fastembed embeddings), off by default —
  see "Page search" above. Usage cost now cache-aware with Opus 5.5 / Sonnet 5.5 / Haiku 5.5 prices
  (Opus 5.5 was billed at Opus 5 rates before). Sonnet 5.5 / Haiku 5.5 in the model dropdown.
- **10-23** 1-hour prompt cache for the brand price lists: breakpoint right after the price-list
  file blocks (`KnowledgeInput.stableFileCount`, ttl `1h`, written at 2× once, read at 0.1× by every
  quote/chat of that brand within the hour), system prompt 1h, last block (rules / pages) 5m.
  Usage cost prices 1h writes at 2× (`cache_creation.ephemeral_1h_input_tokens`).
- **11-12** Brand **ABB** (company id 7): price list "Price List 1" = `ABB_Electrification India
  Product Pricelist.pdf` (404 pages, 135 MB; doc id 7), rule group "MCCB" with 8 Common rules
  (#26–33) written from `files/Rules ABB.xlsx` (ABB column + Common Points 9–11) in the LK rules'
  format: Tmax TM releases (TM without a version → TMA, matches the LK spec), Ekip releases
  (LSI → Ekip Dip LS/I, LIG → Ekip Dip LIG, LSIG → Ekip Dip LSIG; higher Ekip only when the BOQ
  needs its functions), breaking-capacity letters B/C/N/S/H + XT1 75% / XT3 50% Ics, handle +
  spreader sets per frame. Upload size limit removed (`middleware/upload.ts`). Every ABB page starts
  with the same header line, so page search sees one section per page.
- **11-12** API key changed by the user (workspace `wrkspc_…`): files trained
  with the old key are NOT readable with the new one (Files API 404) — LK's 2 price lists + 8 rules
  were trained again (free; OCR cached). After any key / workspace change, train every brand again.
  ABB training took 58 min on this laptop (1,164 embedded images OCR'd on a low-power i5-1235U).
- **11-12** First ABB quote #21 (`files/ABB BOQ 1.xlsx`, page search ON, Sonnet 5.5): 24 / 45 lines
  priced, 55 of 404 pages sent, cost **$1.46** (plan $0.23, main quote $1.04 in 2 segments with ~59k
  output tokens — Sonnet 5.5's default `high` effort thinking is billed as output; fill-in $0.19).
  Compared with the customer's final BOM (`files/Customer ABB Input file/.../<customer final BOM
  .pdf>`, 2 boards only, no codes): MCCB + accessories 33 lines →
  42% exact, 67% exact+partial; all 96 ABB lines → ~16% / ~25% (MCB, ACB, contactors, timers have no
  ABB rules yet). Of the 11 missing MCCB-scope lines: 6 = rule gaps, 3 = the R10 design differs
  from the BOQ (320A feeder not in the BOQ), 2 = a repeated handle/spreader line in the original.
  **Rule gaps found (not yet added — user to decide):** (1) aux + trip alarm contacts (2 per MCCB)
  on main-panel outgoing MCCBs even when the BOQ says nothing (not on APFC stages); (2) TMA not
  available at the rating (below 40A) → TMD; (3) list handle + spreader even when the MCCB itself
  is not found. Also no ACB / MCB / contactor / timer rule groups for ABB.
- **11-17** Customer review of quote #21's BOM (`files/Ptta_LT_Panel-ABB_BOQ_1-12.11.2026-Q21_ouroutput.xlsx`)
  fixed in rules/prompts (backup of both tables before the change: `db/backup_rules_2026-11-17.sql`,
  git-ignored): (1) incomer MCCB always gets AUX-C 1Q+1SY (aux + trip alarm) — rule #31;
  (2) 32A MCCB was unpriced: ABB's TM table is "TMD / TMA*, *40 A onwards" → below 40A select the
  TMD row (#26, #27), and handle + spreader are listed even when the MCCB is unpriced (#30);
  (3) incomer MFM (EM 6400 → ABB M1M with RS485), 3 CTs (rating/5A), RYB + ON/OFF/TRIP LED lamps,
  3 × 6A 1P control MCBs, selector switch — each its own line under the INCOMER feeder (#31, renamed
  "Metering, indication & incomer accessories"); (4) `quote.knowledge.system` (DB + defaults): every
  BOQ device line is a feeder (ACB incomers / outgoings no longer dropped even without ACB rules —
  listed unpriced), order = incomer → outgoings high → low rating, panel-level items under the
  incomer, not the first feeder; code safety net sorts feeders incoming → outgoing → other
  (`quote.knowledge.ts: feederRank`). Rules #26/27/30/31 need **Train again** (until then sent inline).
  Still open: no ABB ACB rule group (Emax 2) — ACB incomers come out unpriced.
- **11-19** Regenerate of #21 failed after 7 min, "Unexpected end of JSON input" (~$1.23 spent: plan +
  32k-token segment + 23k continuation). Sonnet 5.5 thinks by default (effort high) and thinking counts
  toward max_tokens, and the new rules make the BOM longer. Fix in `claude-provider.ts`: segment cap
  32k → 64k; in JSON mode an answer that is still incomplete JSON is continued like a length cut-off;
  `stop_reason: refusal` → clear error with category; per-segment console log (stop reason, tokens,
  chars). `parseJson` saves the raw answer to `backend/logs/claude-answer-<ts>.txt` (git-ignored) and
  shows a real error instead of the bare SyntaxError.
- **11-30** Customer's 5-point change list: no customer creation; background price data + verification
  (LK 297/345 + 3034/3168, ABB 3035/3046 rows verified; 78 of 78 codes found on saved quotes agree);
  CRM opportunity number; one common rule per brand (joined from the Common rules, 16 old rows kept);
  self-learning. Migration `20261130100000_crm_common_rules_price_data`; backup before it:
  `db/backup_before_rules_2026-11-30.sql` (git-ignored). Tested with the AI blocked / faked — the
  learning prompt and a full quote have NOT been run against Claude yet.
- Open ideas (not built): cost plan — chat without price lists, 1h caching, model tiering,
  parsed catalogue with candidate rows; local Ollama tier; LiteParse for PDF tables (tested,
  not adopted).

## Data currently trained (dev DB, 2026-11-12)

All trained with the current API key, workspace `wrkspc_…`, and indexed for
page search (pgvector).

| Brand | Price lists | Rules |
|---|---|---|
| **LK** (company 1) | Price List 1 (48 pages, doc 5), Price List 2 (156 pages, doc 6) | group "MCCB", 8 rules (#12–19) |
| **ABB** (company 7) | Price List 1 (404 pages, 664k chars, doc 7) | group "MCCB", 8 rules (#26–33) |

Settings: provider Claude, model `claude-sonnet-5-5`, quote engine `claude`, page search ON.
Rough cost per whole-file quote on Sonnet 5.5: LK ~$0.85–1.10, ABB ~$1.50–1.90 (first quote of the
hour; later ones within the hour much less). Selecting LK + ABB together ≈ $2.50–2.90.
