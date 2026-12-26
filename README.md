# PlaceMentor

**Know your gap. Own your placement.**

PlaceMentor is an AI-powered campus placement and skill-gap mentor. It helps students understand where they stand against target companies, generates a focused 7-day preparation plan, and supports practice through mock interviews and an AI mentor.

## Status: Phases 1–6 complete (through Weekly Reporting + Chat Mentor)

### Phase 1 — Foundation + Design System
- FastAPI backend scaffolded with health endpoint and DB/Chroma initialization
- Next.js 14 (App Router) + TypeScript + Tailwind frontend scaffolded
- Professional navy/white/muted-blue design system (tokens in `tailwind.config.ts` and `globals.css`)
- Shared motion variants in `frontend/lib/motion.ts`
- Reusable UI primitives: Navbar, FloatingLogos, StatCard, Skeleton, Toast, placeholders for phase components
- Landing page with hero, feature section, how-it-works, CTA, and floating company logo background
- Dashboard/Plan/Interview/Chat placeholder pages styled consistently
- SQLAlchemy models for User, Company, SkillGap, Plan, Task, Verification, MockInterview, WeeklyReport
- ChromaDB persistent collection setup
- `.env.example` and initial README

### Phase 2 — Profile Ingestion
- `/onboarding` 3-step wizard wired to the backend APIs:
  1. Drag-and-drop resume upload → `POST /api/profile/upload-resume` → displays Gemini-extracted skills, education, projects, experience, and summary
  2. GitHub / LeetCode / Codeforces handle inputs with debounced live validation via `GET /api/profile/{github,leetcode,codeforces}/{handle}`
  3. Name, target role, up to 3 target companies, and self-assessment sliders → `POST /api/profile/` persists the merged profile
- Gemini structured resume extraction is the **primary path**: native PDF inline_data (or text for DOCX/TXT), `response_mime_type=application/json`, `response_schema`, and Pydantic validation (`ResumeExtract`). Heuristic extraction is now fallback-only on Gemini errors and is explicitly flagged via `extraction_method` + `warning`.
- Guest JWT session endpoints (`POST /api/auth/guest`, `GET /api/auth/me`) let onboarding persist profiles before the Phase 7 login/signup UI.
- Pytest service + API flow tests in `backend/tests/`, including Gemini primary-path verification on a real sample PDF (`scripts/make_sample_resume.py`).

### Phase 3 — Company Requirements + Skill Gap
- `scripts/seed_companies.py` idempotently seeds Amazon, Google, Microsoft, TCS, and Infosys with job descriptions, core skills, and interview patterns into SQL + ChromaDB (`placementor_companies`, 15 embedded chunks).
- `POST /api/company/add-custom` chunks, embeds, and stores custom JDs in ChromaDB plus a SQL company row; `GET /api/companies` lists available companies with chunk counts.
- `gap_service.compute_gap(user_id, company_ids)` semantically retrieves company requirements from ChromaDB, compares them to the saved profile via Gemini structured JSON (`response_mime_type=application/json`, `response_schema`, Pydantic validation), and persists `SkillGap` rows with severity `critical` / `moderate` / `strong` plus a `GapAnalysis` summary.
- `GET /api/gap/{user_id}` computes and returns real gaps on demand when a profile and target companies exist (the Phase 1 baseline stub is gone); `POST /api/gap/compute` supports recomputation against selected companies.
- `/dashboard` renders a custom Recharts `SkillRadar` (muted blue, animated entrance, tooltip, center readiness %), animated stat cards, severity indicators, the AI-generated gap explanation, and the company selection / custom-JD form.

### Phase 6 — Weekly Reporting + Chat Mentor + Integrations
- `POST /api/report/weekly/{user_id}` aggregates current-plan task completion, skill progress and remaining gaps, and completed mock-interview score trends into a persisted weekly report. Gemini generates a Pydantic-validated JSON narrative; a clear local summary is used when Gemini is unavailable.
- `/api/report/{user_id}/email-preview` formats an optional weekly email digest. Gmail sending/OAuth is not implemented; the application provides a copyable preview and reports whether OAuth client credentials are configured.
- `/api/report/{user_id}/calendar.ics` exports the current 7-day plan as an iCalendar file. Calendar OAuth is optional; the `.ics` download remains available without it.
- `POST /api/chat` routes messages through a LangGraph intent router for replanning, adding a target company/JD, starting a mock interview, or explaining a concept. The mentor context includes saved profile skills and summary, roles and target companies, self-assessment, skill gaps, plan progress, and recent interview state.
- `/chat` keeps recent conversation history in browser storage, displays typing and incremental reply indicators, and surfaces request errors. `/dashboard` includes weekly completion and skill cards, an interview-score trend, and the AI narrative.
- Gemini calls use JSON-mode structured outputs validated against Pydantic models. Gemini, YouTube, Gmail, and Calendar unavailability have local response or download-preview fallbacks.

## Design direction

**Classic Professional: Navy + White + Muted Blue**

- Calm, trustworthy, premium SaaS aesthetic
- No neon/purple/pink gradients
- Subtle borders, restrained shadows, clean typography (Inter + JetBrains Mono)
- Signature element: distributed monochrome floating company logos behind content (subtle, low-opacity, transform-only animation)

## Tech stack

**Backend**
- Python 3.11+ (FastAPI)
- SQLAlchemy + SQLite (dev default)
- ChromaDB (persistent local)
- Pydantic v2
- Gemini 1.5 Pro (structured JSON resume extraction via `google-generativeai`)

**Frontend**
- Next.js 14 (App Router)
- TypeScript
- Tailwind CSS
- Framer Motion
- Recharts
- Lucide icons

## Repository structure

```text
/backend
  /app
    main.py
    config.py
    /api        # FastAPI routes (auth/profile/gap/plan/interview/report)
    /agents     # LangGraph agents (Phase 4+)
    /tools      # GitHub/LeetCode/Codeforces/YouTube/Calendar/Gmail tools
    /db         # SQLAlchemy models, schemas, Chroma client
    /services   # Business logic
  /tests
  requirements.txt
/frontend
  /app          # Next.js App Router pages
  /components   # UI components (FloatingLogos, Navbar, etc.)
  /lib          # api client, motion variants
  /public/logos # Monochrome company SVG wordmarks
/scripts
/.env.example
/README.md
```

## Setup

### Prerequisites
- Python 3.11+
- Node.js 18+ and npm

### 1) Environment

```bash
cp .env.example .env
```

Fill in values as needed. `.env` is loaded from the repository root (one level above `backend/`). **A real `GEMINI_API_KEY` is required for live Gemini resume extraction.** If `GEMINI_MODEL` (default `gemini-1.5-pro` per PRD) is unavailable for your key, the service logs a warning and automatically selects a supported `generateContent`-capable Gemini model. With a missing or placeholder key, `/api/profile/upload-resume` logs the error and falls back to heuristic extraction (clearly flagged in the response). GitHub, LeetCode, and Codeforces are public APIs and work without keys (with graceful fallback on failure).

### 2) Backend

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python -m app.main
```

Backend runs on `http://localhost:8000`.
- Health: `GET /health`
- Swagger docs: `http://localhost:8000/docs`

### 3) Frontend

```bash
cd frontend
npm install
npm run dev
```

Frontend runs on `http://localhost:3000`.

## API

- `GET /health` – service health
- `POST /api/auth/signup` – create user (returns JWT)
- `POST /api/auth/login` – login (returns JWT)
- `POST /api/auth/guest` – create a temporary guest session for onboarding (returns JWT)
- `GET /api/auth/me` – current user from JWT
- `POST /api/profile/upload-resume` – multipart resume upload; Gemini structured JSON extraction (primary) with flagged heuristic fallback
- `GET /api/profile/github/{username}` – GitHub profile signals (repos, languages, stars, 90-day commits)
- `GET /api/profile/leetcode/{handle}` – LeetCode stats via GraphQL (solved, difficulty split, topic tags, graceful fallback)
- `GET /api/profile/codeforces/{handle}` – Codeforces rating + solved tags (graceful fallback)
- `POST /api/profile/` – merge/save profile (resume, handles, fetched signals, self-assessment, target roles)
- `GET /api/companies` – list seeded and custom companies with Chroma chunk counts
- `POST /api/company/add-custom` – chunk, embed, and store a custom job description in ChromaDB + SQL
- `GET /api/gap/{user_id}` – real computed skill gaps, readiness %, and AI explanation (computed on demand when a profile exists)
- `POST /api/gap/compute` – recompute gaps for selected company IDs
- `GET /api/plan/{user_id}` – returns plan when available (Phase 4)
- `POST /api/plan/task/{task_id}/toggle` – toggle task completion
- `POST /api/report/weekly/{user_id}` – generate and persist a weekly progress report
- `GET /api/report/{user_id}` – return the latest weekly report
- `POST /api/report/{user_id}/email-preview` – format the weekly digest for email or copy
- `GET /api/report/{user_id}/calendar.ics` – download the current plan as an iCalendar file
- `POST /api/chat` – route a context-aware mentor message and return a reply/actions

### 4) Seed company knowledge base

```bash
cd backend && source .venv/bin/activate && python ../scripts/seed_companies.py
```

Seeds Amazon, Google, Microsoft, TCS, and Infosys into SQL + ChromaDB (idempotent).

### Running tests
```bash
cd backend && .venv/bin/pytest -q
```

## Environment variables

See `.env.example` for the full list. Key variables:

- `SECRET_KEY` – JWT signing secret
- `DATABASE_URL` – SQLAlchemy DB URL (default SQLite)
- `CHROMA_PERSIST_DIR` – Chroma persistence directory
- `GEMINI_API_KEY` – **required** for live Gemini structured resume extraction (placeholder values disable Gemini and trigger the flagged fallback)
- `GEMINI_MODEL` – requested Gemini model (`gemini-1.5-pro` default); auto-selects an available supported model if the requested one is unavailable for the key
- `NEXT_PUBLIC_API_URL` – frontend API base URL

## Notes & assumptions

- Live Gemini extraction requires a real `GEMINI_API_KEY` in `.env`. The heuristic fallback is never used when Gemini is configured and succeeds; any fallback is logged and returned with `extraction_method: "fallback_heuristic"` plus a `warning`.
- `scripts/make_sample_resume.py` generates a valid sample PDF for end-to-end and pytest verification.
- `/api/gap/{user_id}` computes real Gemini gaps on demand when a profile plus target companies exist; users with no profile receive an empty gap list and an onboarding prompt (no baseline stub).
- Company logo background uses local monochrome SVG wordmarks in `/frontend/public/logos/` for reliability and performance (no external hotlinking). They are subtle, distributed, and respect `prefers-reduced-motion`.
- `AuroraBackdrop.tsx` is kept as a minimal, non-colorful backdrop component to satisfy structure without violating the professional theme.
- Guest JWT sessions are used in onboarding until the Phase 7 login/signup UI and route protection are added.

## Next phase

- **Phase 7**: Auth UI/route protection, polish, tests, docker-compose, QA

## Development commands

```bash
# Backend
cd backend && python -m app.main

# Frontend
cd frontend && npm run dev
```
