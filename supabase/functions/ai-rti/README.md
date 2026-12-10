# RTIAssist AI gateway (`ai-rti`)

Secure LLM layer for RTIAssist. The React app calls this Supabase Edge
Function with the citizen's Supabase session. The Groq/Gemini API keys stay in
Supabase secrets and are **never** shipped to the browser.

```
React (Vercel)
  └─ supabase.functions.invoke('ai-rti', { body: { feature, ... } })
        └─ ai-rti (Deno)
             ├─ verify JWT (auth.getUser)
             ├─ per-user hourly quota (ai_requests)
             ├─ Groq  (primary)
             ├─ Gemini (fallback)
             ├─ validate JSON
             └─ log tokens + latency + status
```

## Features

| `feature` | Purpose | Main output |
|---|---|---|
| `extract` | Read the citizen complaint and structure it | facts, objective, department, confidence, reasoning |
| `recommend` | Suggest the authority that holds the record | department, ministry, confidence, alternatives |
| `draft` | Improve + translate an RTI draft | full draft in the selected language |
| `analyze` | Compare a government reply with the request | summary, answered/not answered, appeal grounds |

The frontend currently uses `extract` during case creation and `draft` from the
draft preview modal (`✨ Improve with AI`). `recommend` and `analyze` are ready
for the response-analysis / OCR phase.

## One-time setup

### 1. Find your project ref

`VITE_SUPABASE_URL` looks like `https://abcdefghijklmnop.supabase.co`.
The project ref is `abcdefghijklmnop`.

### 2. Log in to the CLI

```bash
npx supabase login
```

No `supabase link` is needed. Every command below passes
`--project-ref YOUR_PROJECT_REF` directly, which avoids the database-password
prompt that `link` can trigger.

### 3. Create the usage table

Open **Supabase Dashboard → SQL Editor → New query**, paste the contents of
[`../../ai_schema.sql`](../../ai_schema.sql), and run it.

This creates `public.ai_requests` (usage log + rate-limit source) with RLS so a
citizen can only read their own rows.

### 4. Get free API keys

| Provider | Where | Notes |
|---|---|---|
| **Groq** (primary) | <https://console.groq.com/keys> | Very low latency |
| **Gemini** (fallback) | <https://aistudio.google.com/app/apikey> | Strong JSON + Indic languages |

You can start with only one key; the function uses whichever is configured.
Set both for automatic fallback.

### 5. Store the keys as Supabase secrets

```bash
npx supabase secrets set \
  GROQ_API_KEY=gsk_xxxxxxxxxxxxxxxx \
  GEMINI_API_KEY=AIzaSyxxxxxxxxxxxx \
  --project-ref YOUR_PROJECT_REF
```

Optional overrides:

```bash
npx supabase secrets set \
  GROQ_MODEL=llama-3.3-70b-versatile \
  GEMINI_MODEL=gemini-2.5-flash \
  AI_HOURLY_LIMIT=40 \
  AI_ALLOWED_ORIGIN=https://rti-assist-application.vercel.app \
  --project-ref YOUR_PROJECT_REF
```

Model names change over time. If you see a "model not found" error in the
function logs, set `GROQ_MODEL` / `GEMINI_MODEL` to a current model from the
provider console.

### 6. Deploy the function

```bash
npx supabase functions deploy ai-rti --no-verify-jwt --project-ref YOUR_PROJECT_REF
```

**Why `--no-verify-jwt`?** Browser CORS preflight (`OPTIONS`) carries no
Authorization header, so the platform-level JWT check can reject it before the
function runs. The function performs its own `auth.getUser()` check and returns
`401` for every request without a valid citizen token. The function is still
private in practice.

### 7. Turn the flag on

Local `.env`:

```env
VITE_AI_ENABLED=true
```

Vercel: **Project → Settings → Environment Variables → Add**
`VITE_AI_ENABLED = true` (Production + Preview), then **Redeploy**.

> Never put `GROQ_API_KEY` or `GEMINI_API_KEY` in a `VITE_*` variable. Every
> `VITE_*` value is embedded in the public browser bundle.

### 8. Verify

1. Log in to the app.
2. Create a case with a real complaint (at least a sentence).
3. After "Action recommended", you should see an **✨ AI assessment** card with
   a suggested department and confidence.
4. Open the draft → click **✨ Improve with AI** → the text is rewritten in the
   selected language, and **Download Word (.docx)** saves the AI version.

If AI is off, not deployed, rate-limited, or the provider is down, the app
silently keeps the existing rule-based facts and template draft. Citizens never
see a broken flow.

## Request / response contract

Request:

```json
{
  "feature": "draft",
  "case_id": "uuid-optional",
  "description": "My ration card application was rejected...",
  "state": "Uttar Pradesh",
  "language": "hindi",
  "department": "Food & Public Distribution Department",
  "ministry": "",
  "template_draft": "full template text..."
}
```

Success:

```json
{
  "ok": true,
  "feature": "draft",
  "provider": "groq",
  "model": "llama-3.3-70b-versatile",
  "latency_ms": 850,
  "draft": "...",
  "language": "hindi",
  "warnings": []
}
```

Failure:

```json
{ "ok": false, "error": "Human-readable reason", "latency_ms": 320 }
```

Status codes: `400` bad input, `401` not logged in, `405` wrong method,
`429` hourly quota reached, `502` provider/parse failure.

## Quota + logging

- Default limit: **40 successful calls per user per rolling hour**
  (`AI_HOURLY_LIMIT`, set `0` to disable).
- Each call is logged in `public.ai_requests`: feature, provider, model,
  tokens in/out, input size, latency, status, error.
- Raw complaint text and government replies are **not** logged.
- Citizens can read only their own rows via RLS.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `Please log in first` (401) | Session expired; log in again. |
| `Hourly AI limit reached` (429) | Wait, or raise `AI_HOURLY_LIMIT`. |
| `No AI provider is configured` | Set `GROQ_API_KEY` and/or `GEMINI_API_KEY`. |
| `GROQ_API_KEY is not configured` | Secret missing for this project ref. |
| `model ... not found` | Set `GROQ_MODEL` / `GEMINI_MODEL` to a current model. |
| `AI request timed out` | Provider slow/offline; template draft still works. |
| CORS error in browser | Set `AI_ALLOWED_ORIGIN` to your exact Vercel URL and redeploy. |
| AI button missing | `VITE_AI_ENABLED` is not `true`, or the site was not redeployed. |

## Local development (optional)

```bash
npx supabase functions serve ai-rti --no-verify-jwt --env-file supabase/.env.local
```

`supabase/.env.local` (git-ignored):

```env
GROQ_API_KEY=...
GEMINI_API_KEY=...
```

Then point the frontend at the local function only if you know how to override
the Supabase functions URL; otherwise test against the deployed function.
