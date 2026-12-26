# PlaceMentor

**Know your gap. Own your placement.**

PlaceMentor is an AI-powered campus placement and skill-gap mentor. It helps students understand where they stand against target companies, generates a focused 7-day preparation plan, and supports practice through mock interviews and an AI mentor.

## Status: Phase 7 complete (final polish and QA)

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
- Email/password JWT accounts and guest JWT sessions (`POST /api/auth/signup`, `/api/auth/login`, `/api/auth/guest`) let onboarding persist profiles.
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

### Phase 7 — Authentication + Final Polish
- `/login` and `/signup` provide email/password authentication with JWT storage; onboarding can still start as a guest.
- `/dashboard`, `/plan`, `/interview`, and `/chat` are guarded by Next.js middleware and a client-side `/api/auth/me` verification. Invalid sessions are cleared and redirected to login.
- API requests include correlation IDs and structured access/error logs. API endpoints use bounded in-memory rate limits, with stricter limits for signup, login, and guest-session creation.
- Shared success/error toast notifications, recoverable route error states, and responsive navigation are used throughout the app.
- `scripts/seed_demo.py` idempotently adds a demo account, profile, gaps, weekly plan, completed mock interview, and report. The password must be supplied through `DEMO_PASSWORD`.
- `docker-compose.yml` runs the frontend, backend, and persistent ChromaDB service. Local SQLite and on-disk ChromaDB remain supported outside Docker.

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
- ChromaDB (persistent local or HTTP service)
- Pydantic v2
- Gemini 1.5 Pro (structured JSON resume extraction via `google-generativeai`)

**Frontend**
- Next.js 14 (App Router)
- TypeScript
- Tailwind CSS
- Framer Motion
- Recharts
- Lucide icons
- Docker Compose (optional deployment)

## Architecture

```mermaid
flowchart LR
  Browser[Next.js UI] -->|JWT bearer token| API[FastAPI]
  API --> SQL[(SQLite)]
  API --> Chroma[(ChromaDB)]
  API --> Gemini[Gemini structured JSON]
  API --> External[GitHub / LeetCode / Codeforces / YouTube]
  API --> Agents[LangGraph planner, interview, and chat]
  Agents --> SQL
  Agents --> Gemini
```

The frontend owns navigation and presentation. FastAPI services own profile, planning, interview, chat, and report logic; SQLAlchemy stores application data, while ChromaDB stores company requirement embeddings. Gemini calls use JSON-mode responses validated with Pydantic models. Optional external APIs have local or preview fallbacks.

## Screenshots

The screenshots below show the responsive UI at desktop, tablet, and mobile widths:

| Desktop (1440px) | Tablet (1024px) |
| --- | --- |
| ![Dashboard at 1440px](./docs/screenshots/dashboard-1440.png) | ![Dashboard at 1024px](./docs/screenshots/dashboard-1024.png) |

| Mobile (390px) | Login |
| --- | --- |
| ![Dashboard at 390px](./docs/screenshots/dashboard-390.png) | ![Login page](./docs/screenshots/login-1440.png) |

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

Prerequisites: Python 3.11+, Node.js 18+ and npm. Docker Compose is optional.

### Environment

```bash
cp .env.example .env
```

Replace `SECRET_KEY` with a random value before running outside local development (for example, `python3 -c "import secrets; print(secrets.token_urlsafe(32))"`). Gemini and YouTube keys are optional; features use documented fallback behavior when they are not set. The root `.env` is loaded by the backend.

### Docker Compose

Set `SECRET_KEY` in `.env`, then start the three services:

```bash
docker compose up --build
```

Open the app at `http://localhost:3000`, API docs at `http://localhost:8000/docs`, and health at `http://localhost:8000/health`. SQLite and ChromaDB data persist in named Docker volumes.

To seed the demo user, set a private `DEMO_PASSWORD` value in `.env` and run:

```bash
docker compose exec backend python /app/scripts/seed_demo.py
```

Sign in with `DEMO_EMAIL` (default `demo@placementor.example.com`) and that password. The seed is safe to rerun.

### Local development

Start the backend:

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python -m app.main
```

In another terminal, start the frontend:

```bash
cd frontend
npm ci
npm run dev
```

The frontend runs at `http://localhost:3000`; the backend runs at `http://localhost:8000`. Local mode stores SQLite in `backend/placementor.db` and ChromaDB in `backend/chroma_data/`. Set `CHROMA_HOST` to use an HTTP ChromaDB service instead.

To create the local demo data, set `DEMO_PASSWORD` and run:

```bash
cd backend
DEMO_PASSWORD='choose-a-local-password' python ../scripts/seed_demo.py
```

### Running tests and builds

```bash
cd backend && ./.venv/bin/pytest -q
cd frontend && npm run build
```

The API includes `/docs` (Swagger UI) and `/openapi.json`.

## API

All request and response bodies are JSON unless noted. Authenticated frontend requests use `Authorization: Bearer <access_token>`. Signup and login return `{ "access_token": "...", "token_type": "bearer" }`.

| Method and path | Purpose |
| --- | --- |
| `GET /health` | Liveness status |
| `POST /api/auth/signup` | Create an account (`name`, `email`, `password`; password 8+ characters) |
| `POST /api/auth/login` | Exchange email/password for a JWT |
| `POST /api/auth/guest` | Start a guest onboarding session |
| `GET /api/auth/me` | Validate a bearer token and return the current user |
| `POST /api/profile/upload-resume` | Upload PDF, DOCX, or text resume (multipart, max 5MB); structured Gemini extraction with fallback |
| `GET /api/profile/github/{username}` | Fetch GitHub profile and activity signals |
| `GET /api/profile/leetcode/{handle}` | Fetch LeetCode problem and topic signals |
| `GET /api/profile/codeforces/{handle}` | Fetch Codeforces rating and solved-problem signals |
| `POST /api/profile/` | Save merged resume, handles, self-assessment, roles, and company targets |
| `GET /api/companies` | List seeded and custom company requirements |
| `POST /api/company/add-custom` | Add a company and job description to SQL + ChromaDB |
| `GET /api/gap/{user_id}` | Return stored/computed skill gaps and readiness |
| `POST /api/gap/compute` | Recompute gaps for selected company IDs |
| `GET /api/plan/{user_id}` | Return the current 7-day plan |
| `POST /api/plan/generate` | Generate a plan from the current profile and gaps |
| `POST /api/plan/verify` | Verify completion and adapt the plan when needed |
| `POST /api/plan/task/{task_id}/toggle` | Set task completion state |
| `POST /api/quiz/submit` | Submit a plan checkpoint quiz |
| `POST /api/interview/start` | Start DSA, system-design, or behavioral practice |
| `POST /api/interview/answer` | Submit an interview answer and receive a follow-up |
| `POST /api/interview/end` | Score and complete an interview |
| `GET /api/interview/{user_id}` | List recent interviews |
| `POST /api/report/weekly/{user_id}` | Generate and persist weekly progress |
| `GET /api/report/{user_id}` | Return the latest weekly report |
| `POST /api/report/{user_id}/email-preview` | Format a copyable email digest (sending is not configured) |
| `GET /api/report/{user_id}/calendar.ics` | Download the current plan as an iCalendar file |
| `GET /api/report/{user_id}/calendar-status` | Report Calendar OAuth configuration status |
| `POST /api/chat` | Route a context-aware mentor message and return a reply/actions |

Example login:

```bash
curl -X POST http://localhost:8000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"demo@placementor.example.com","password":"your-demo-password"}'
```

### Seed the company knowledge base

```bash
cd backend && ./.venv/bin/python ../scripts/seed_companies.py
```

Seeds Amazon, Google, Microsoft, TCS, and Infosys into SQL + ChromaDB (idempotent).

## Environment variables

| Variable | Purpose | Default |
| --- | --- | --- |
| `APP_ENV` | Environment label | `development` |
| `SECRET_KEY` | JWT signing key; replace before deployment | `change-me-in-production` |
| `JWT_ALGORITHM` | JWT algorithm | `HS256` |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | JWT lifetime | `10080` |
| `AUTH_RATE_LIMIT_MAX` | Requests per auth endpoint per rate-limit window and client | `10` |
| `RATE_LIMIT_WINDOW_SECONDS` | In-memory rate-limit window | `60` |
| `DATABASE_URL` | SQLAlchemy URL | `sqlite:///./placementor.db` |
| `CHROMA_PERSIST_DIR` | Local Chroma persistence path | `./chroma_data` |
| `CHROMA_COLLECTION` | Vector collection name | `placementor_companies` |
| `CHROMA_HOST`, `CHROMA_PORT`, `CHROMA_SSL` | Optional HTTP Chroma service | local persistent client |
| `GEMINI_API_KEY` | Optional key for structured Gemini features | empty |
| `GEMINI_MODEL` | Requested Gemini model | `gemini-1.5-pro` |
| `YOUTUBE_API_KEY` | Optional YouTube Data API key | empty |
| `GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET` | Optional Calendar OAuth configuration | empty |
| `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET` | Optional Gmail client configuration (digest remains preview-only) | empty |
| `FRONTEND_ORIGIN` | Frontend origin allowed by backend CORS | `http://localhost:3000` |
| `NEXT_PUBLIC_API_URL` | Browser-reachable API URL, set at frontend build time | `http://localhost:8000` |
| `DEMO_EMAIL`, `DEMO_PASSWORD` | Demo seed credentials; password is required by the seed command | example email / empty password |

The built-in rate limiter is per process and per client address; use a shared gateway limiter for multi-worker or multi-replica deployments.

## Notes & assumptions

- Live Gemini extraction requires a real `GEMINI_API_KEY` in `.env`. The heuristic fallback is never used when Gemini is configured and succeeds; any fallback is logged and returned with `extraction_method: "fallback_heuristic"` plus a `warning`.
- `scripts/make_sample_resume.py` generates a valid sample PDF for end-to-end and pytest verification.
- `/api/gap/{user_id}` computes real Gemini gaps on demand when a profile plus target companies exist; users with no profile receive an empty gap list and an onboarding prompt (no baseline stub).
- Company logo background uses local monochrome SVG wordmarks in `/frontend/public/logos/` for reliability and performance (no external hotlinking). They are subtle, distributed, and respect `prefers-reduced-motion`.
- `AuroraBackdrop.tsx` is kept as a minimal, non-colorful backdrop component to satisfy structure without violating the professional theme.
- Authentication page guards validate sessions with `/api/auth/me`; the application APIs continue to use the existing user-ID request shapes.

## Development commands

```bash
# Backend
cd backend && python -m app.main

# Frontend
cd frontend && npm run dev
```
