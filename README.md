# RTIAssist — React Frontend

A clean, standalone **React + Vite + JavaScript + Tailwind CSS** frontend for filing RTI (Right to Information) applications in India, generating legal drafts, and tracking responses — modelled on [`shlok926/rtiassist-api`](https://github.com/shlok926/rtiassist-api).

The original project was a Python **FastAPI** backend plus a React frontend. This repo keeps the UI and feature set, but makes the data layer **swappable** so you can run it with:

- **Mock** (default) — everything in `localStorage`, zero setup
- **Supabase** — Postgres + Auth + Storage (schema included)
- **Firebase** — Firestore + Auth + Storage (rules included)
- **REST** — the original FastAPI backend (contract documented)

---

## Quick start

```bash
npm install
npm run dev
```

Open the printed URL (default `http://localhost:5173`).

**Demo login (mock mode):**

| Email | Password |
|---|---|
| `demo@rtiassist.app` | `demo1234` |

You can also register any new account — it is stored in your browser only.

### Production build

```bash
npm run build     # outputs to dist/
npm run preview   # serve the production build locally
```

---

## Features

| Area | What it does |
|---|---|
| **RTI generator** | Describe a problem → case is created → recommended action → authority resolution → RTI draft generated. 11 draft languages, 28 states/UTs. |
| **AI assist (optional)** | Secure Supabase Edge Function: fact extraction + department suggestion during case creation, and AI-improved multilingual drafts from the preview modal. Groq primary, Gemini fallback. Off by default; templates always work. |
| **My RTIs (tracker)** | Search, filter by status, deadline countdown/overdue badge, delete, open a case. |
| **Case detail journey** | Confirm extracted facts → confirm action → identify authority → prepare document → mark filed → upload government response → see analysis → start first appeal. |
| **Legal tools** | Second Appeal (CIC), Consumer Court complaint, Legal Notice, Labour Complaint — free drafts generated from templates. |
| **Info pages** | Filing guide, fees calculator, examples library, success stories, about, settings/FAQ. |
| **Auth** | Email/password login & registration modal with session restore. |
| **Notifications** | Deadline panel in the navbar (wired for future data). |

---

## Project structure

```
rtiassist-frontend/
├─ index.html
├─ package.json
├─ vite.config.js
├─ tailwind.config.js
├─ postcss.config.js
├─ .env.example                  # copy to .env and pick a backend
├─ supabase/
│  ├─ schema.sql                 # tables, RLS, storage bucket, triggers
│  ├─ ai_schema.sql              # ai_requests log + per-user quota
│  └─ functions/ai-rti/          # secure Groq/Gemini Edge Function + setup guide
├─ docs/
│  ├─ ENDPOINTS.md               # full API catalog + Supabase/Firebase mapping
│  └─ FIREBASE_SETUP.md          # Firestore/Storage rules + indexes
└─ src/
   ├─ main.jsx                   # React root + AuthProvider
   ├─ App.jsx                    # tab-based navigation + layout
   ├─ index.css                  # Tailwind entry
   ├─ context/
   │  └─ AuthContext.jsx         # auth state via the active adapter
   ├─ lib/
   │  ├─ service.js              # backend selector (mock/supabase/firebase/rest)
   │  ├─ constants.js            # states, languages, status labels/colors
   │  ├─ logic.js                # classification, recommendation, draft templates
   │  ├─ ai.js                  # optional AI client (secure Edge Function)
   │  ├─ supabaseClient.js       # lazy Supabase client
   │  └─ backends/
   │     ├─ mock.js              # localStorage adapter (default)
   │     ├─ supabase.js          # Supabase adapter
   │     ├─ firebase.js          # Firebase adapter (lazy SDK import)
   │     └─ rest.js              # original FastAPI adapter
   └─ components/
      ├─ auth/AuthModal.jsx
      ├─ layout/Navbar.jsx
      ├─ rti/RTIForm.jsx, LanguageModal.jsx, FirstAppealModal.jsx
      ├─ tracker/Tracker.jsx
      ├─ case/CaseDetail.jsx
      ├─ legal/LegalToolsHub.jsx, SecondAppeal.jsx, ConsumerCourt.jsx,
      │        LegalNotice.jsx, LabourComplaint.jsx
      └─ info/FilingGuide.jsx, FeesCalculator.jsx, ExamplesLibrary.jsx,
               SuccessStories.jsx, About.jsx, Settings.jsx
```

---

## Choosing a backend

Copy `.env.example` to `.env`, then set `VITE_BACKEND`.

### Mock (default, no setup)

```env
VITE_BACKEND=mock
```

Data lives in `localStorage` under `rtiassist.mock.*`. Clearing site data resets the demo.

### Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** → paste and run `supabase/schema.sql`.
3. **Authentication → Providers → Email**: for quick demos turn **off** “Confirm email”.
4. **Authentication → URL Configuration**: add `http://localhost:5173`.
5. Copy **Project URL** and **anon public key** into `.env`:

```env
VITE_BACKEND=supabase
VITE_SUPABASE_URL=https://YOUR-ref.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_ANON_KEY
VITE_SUPABASE_BUCKET=response-files
```

> Only the **anon** key goes in the frontend. RLS in `schema.sql` ensures users can only read/write their own cases.

### Firebase

```bash
npm install firebase
```

```env
VITE_BACKEND=firebase
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=...
VITE_FIREBASE_PROJECT_ID=...
VITE_FIREBASE_STORAGE_BUCKET=...
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
```

Apply the Firestore + Storage rules and index from [`docs/FIREBASE_SETUP.md`](docs/FIREBASE_SETUP.md).

### Original FastAPI backend

```env
VITE_BACKEND=rest
VITE_REST_API_URL=http://localhost:8000
```

Start the Python backend from the reference repo, then run the frontend. The adapter uses the exact endpoints listed in [`docs/ENDPOINTS.md`](docs/ENDPOINTS.md).

---

## AI layer (optional, secure)

RTIAssist can use an LLM for:

- **Fact extraction + department suggestion** when a case is created.
- **AI-improved / translated drafts** in the 11 supported languages.
- Ready endpoints for **authority recommendation** and **response analysis**.

The browser calls a **Supabase Edge Function** (`supabase/functions/ai-rti`)
with the citizen's JWT. The Groq/Gemini keys live in Supabase secrets — never in
the frontend bundle. If AI is disabled, not deployed, rate-limited, or the
provider fails, the app silently keeps the existing rule-based facts and
template draft, so the citizen flow never breaks.

Setup (5–10 minutes, free tiers available).

**Windows shortcut:** double-click [`DEPLOY-AI-WINDOWS.bat`](DEPLOY-AI-WINDOWS.bat).
It logs in, stores the keys, deploys the function, and flips
`VITE_AI_ENABLED=true` in `.env`. Or run the steps manually (no `supabase link`
needed — every command takes `--project-ref` directly):

```bash
npx supabase login
# run supabase/ai_schema.sql in the SQL editor
npx supabase secrets set GROQ_API_KEY=... GEMINI_API_KEY=... --project-ref YOUR_PROJECT_REF
npx supabase functions deploy ai-rti --no-verify-jwt --project-ref YOUR_PROJECT_REF
```

Then set `VITE_AI_ENABLED=true` in `.env` (and in Vercel), and redeploy.
Full instructions, contract, quota and troubleshooting are in
[`supabase/functions/ai-rti/README.md`](supabase/functions/ai-rti/README.md).

> Never put an LLM key in a `VITE_*` variable — those values are public.

---

## Endpoint list & data contract

See **[`docs/ENDPOINTS.md`](docs/ENDPOINTS.md)** for:

- every original FastAPI endpoint (method, path, request, response),
- the frontend service interface every adapter implements,
- Supabase and Firestore mappings,
- the database model and case status lifecycle,
- which features require an Edge/Cloud Function for full parity.

---

## Notes & limitations

- **Draft generation falls back to templates.** The optional AI layer improves/translates drafts and suggests departments, but the transparent keyword rules in `src/lib/logic.js` remain the offline fallback and the source of truth for the legal structure.
- **Response analysis is still a placeholder** in the Supabase/Firebase adapters. The `ai-rti` function already supports an `analyze` feature; wiring in PDF text extraction / OCR is the next step.
- **Legal tools are educational drafts**, not legal advice. The generated text includes a disclaimer.
- The app is a tab-based SPA (no React Router) to match the original design. Deep links are therefore not supported out of the box; add `react-router-dom` if you need URLs per screen.
- The original repo's admin authority-management, Telegram bot, MOA drafting, and company-registration screens are **not part of the citizen UI** and are documented but not rebuilt.

---

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the Vite dev server |
| `npm run build` | Production build to `dist/` |
| `npm run preview` | Preview the production build |

Built with React 18, Vite 5, Tailwind CSS 3.
