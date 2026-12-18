# CTF-Builder

**CTF-Builder** is a full-stack Capture The Flag (CTF) competition platform built as a cohesive monorepo with an **Organizer Command Console** (`client-admin`), a **Participant Crew Terminal** (`client-participant`), and a real-time **Node.js + PostgreSQL + Redis + Socket.io** backend (`server`).

---

## Monorepo Structure

```text
ctf-builder/
├── client-admin/         # React + TypeScript Organizer Dashboard, Event Wizard & Challenge CMS (port 5174)
├── client-participant/   # React + TypeScript Participant Terminal, Team Bay & Live Scoreboard (port 5173)
├── server/               # Node.js + Express + Socket.io + PostgreSQL + Redis backend (port 4000)
│   ├── src/db/           # Relational SQL schema, migration runner, DB client & demo seed script
│   ├── src/cache/        # Redis Sorted Set leaderboard, rate limiter & dev fallback store
│   ├── src/lib/          # Auth (scrypt + JWT), flag HMAC verification, scoring engine, safe uploads
│   ├── src/routes/       # Auth, Admin CMS, Participant Events/Teams/Submissions & Sandbox targets
│   └── src/tests/        # Automated Vitest security, scoring, team & Socket.io integration suite
├── docker-compose.yml    # PostgreSQL 16 + Redis 7 services for containerized local or staging use
└── .env.example          # Environment configuration template
```

---

## Quick Start (Local Development)

### Prerequisites
- **Node.js >= 20** (`npm` workspace support)
- Optional: **Docker** (or local PostgreSQL 16 + Redis 7). If PostgreSQL or Redis is not running locally in `development` mode, the server automatically uses an **embedded PostgreSQL engine (`@electric-sql/pglite` persisted to `server/.data/pglite`)** and an **in-memory Redis-compatible Sorted Set & rate-limit store**, logging the active mode on startup.

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment (Optional for Dev)
Copy `.env.example` to `.env` if you want to customize ports, secrets, or connect to external PostgreSQL / Redis:
```bash
cp .env.example .env
```

To run real PostgreSQL and Redis locally with Docker:
```bash
docker compose up -d
```

### 3. Run Database Migrations & Seed Demo Event
```bash
npm run db:migrate
npm run db:seed
```
To reset and re-seed the Demo Event cleanly:
```bash
npm --workspace=server run db:seed -- --force
```

### 4. Start All Applications
```bash
npm run dev
```
This launches:
- **Backend API + Socket.io:** http://localhost:4000
- **Participant Crew Terminal:** http://localhost:5173
- **Organizer Command Console:** http://localhost:5174

---

## Local Development Demo Credentials

> **WARNING — DEVELOPMENT CREDENTIALS ONLY:**
> These seeded accounts are strictly for local development and evaluation. Never deploy with default credentials; override `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_PLAYER1_*`, and `SEED_PLAYER2_*` in `.env` (or rotate passwords and disable dev seeding in production via `NODE_ENV=production`).

| Role | Username | Email | Password | Team |
| :--- | :--- | :--- | :--- | :--- |
| **Organizer (Admin)** | `Commander` | `commander@ctfbuilder.dev` | `Commander!2026` | — |
| **Participant 1** | `RedVisor` | `player1@ctfbuilder.dev` | `Crewmate!2026` | `Red Squadron` (`RED-CREW`) |
| **Participant 2** | `CyanPulse` | `player2@ctfbuilder.dev` | `Crewmate!2026` | `Red Squadron` (`RED-CREW`) |

`RedVisor` and `CyanPulse` belong to the same team (`Red Squadron`), so solving a challenge on one account immediately updates the solved status for the teammate without double-awarding points.

### Seeded Demo Event Challenges ("Skeld Breach: Sector 7")
1. **Airlock Beacon** (`Web`, Easy) — Inspect HTTP headers from `/sandbox/airlock-beacon` or `beacon_capture.http` and decode Base64 header `X-Airlock-Token`.
2. **Nav-Console Cookie Forgery** (`Web`, Medium) — Fetch a cadet badge from `/sandbox/nav-console`, forge `{"crew":"cadet","role":"captain","clearance":9}`, Base64-encode, and query `/sandbox/nav-console/vault?badge=...`.
3. **Distress Cipher Alpha** (`Crypto`, Easy) — Decode hex in `distress_transmission.txt` and reverse a +7 Caesar letter shift.
4. **Reactor Key Reuse** (`Crypto`, Hard) — Exploit two-time-pad XOR keystream reuse in `reactor_packets.json` using known plaintext `SKELD_TELEMETRY_V2|STATUS=NOMINAL|CORE_TEMP=318K`.
5. **MedBay Blackbox PCAP** (`Forensics`, Medium) — Inspect UDP port `4444` exfiltration payloads inside `medbay_capture.pcap`.

The seed script also creates a published **Upcoming** event (`Polus Reactor Siege`) with a sealed challenge so you can verify server-side pre-launch timing locks.

---

## Scoring Formula

Events support either **Dynamic Parabolic Decay** (`scoringMode: "dynamic"`) or **Fixed Points** (`scoringMode: "fixed"`):

### Dynamic Scoring Formula
Let $B$ be `basePoints`, $M$ be `minPoints`, $D$ be `decay`, and $S$ be the number of teams that have solved the challenge:

$$\text{points}(S) = \max\left(M,\ \left\lceil B - (B - M) \cdot \left(\frac{\min(D, \max(0, S - 1))}{D}\right)^2 \right\rceil\right)$$

- **First Blood ($S = 1$) & Unsolved ($S = 0$):** Worth full $B$ points.
- **Decay ($1 < S \le D + 1$):** Value smoothly decays down to the minimum floor $M$ as more crews solve the task, and all teams holding that solve reflect the updated point value.
- **Tie-Breaking in Redis Sorted Sets:** Scores are stored in Redis `ZSET` (`leaderboard:z:{eventId}`) as `totalPoints + (MAX_EPOCH_SEC - lastSolveEpochSec) / 1e10`, ensuring earlier solvers rank strictly higher on ties while preserving exact integer `totalPoints`.

---

## Security & Architecture Decisions

1. **Server-Side Role & Event Timing Enforcement:**
   - Public registration strictly sets `role = 'participant'`; organizer endpoints (`/api/admin/*`) enforce `requireAuth` + `requireAdmin` (`403 Forbidden` for participants).
   - Unpublished (`DRAFT`) events are hidden from participant endpoints.
   - `UPCOMING` events return `403 EVENT_NOT_STARTED` on challenge listing and attachment download routes until `now >= start_time`.
   - `ENDED` events reject flag submissions with `403 EVENT_ENDED`.
2. **Confidential Flag Handling:**
   - Static flags are never stored in plaintext; each challenge generates a random 16-byte `flag_salt` and stores `HMAC-SHA256(FLAG_HMAC_SECRET, salt + ":" + flag)`.
   - Per-team dynamic flags derive deterministic tokens via `HMAC-SHA256(FLAG_HMAC_SECRET, "dyn:" + challengeId + ":" + flagSalt + ":" + teamId)`.
   - All verification uses `crypto.timingSafeEqual`. Participant SQL projections explicitly omit `flag_hash`, `flag_salt`, and `dynamic_prefix`.
3. **Anti-Brute-Force Rate Limiting (Redis):**
   - Atomic Redis `INCR` + `EXPIRE` counters throttle both per-`(user, challenge)` attempts (`5` per `60s` by default) and global per-user attempts (`20` per `60s`), returning HTTP `429` with `Retry-After`.
4. **Atomic Team Solves & Single Award:**
   - PostgreSQL enforces `UNIQUE (challenge_id, team_id)` on `solves` and `UNIQUE (event_id, user_id)` on `team_members`.
   - Flag submission runs inside a database transaction (`ON CONFLICT DO NOTHING`) so concurrent submissions by teammates cannot double-award points.
5. **Safe Attachment Uploads & Downloads:**
   - Uploads are limited to 10 MB, validated against an explicit safe extension allowlist (`.pcap`, `.pcapng`, `.bin`, `.elf`, `.json`, `.txt`, `.zip`, etc.), stored under UUID filenames inside `server/uploads/` with path-traversal checks, and served with `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`.

---

## Environment Variables

See `.env.example` for all variables:
- `PORT`: Backend HTTP + Socket.io port (default `4000`)
- `NODE_ENV`: `development`, `test`, or `production`
- `CORS_ORIGINS`: Comma-separated frontend origins (default `http://localhost:5173,http://localhost:5174`)
- `JWT_SECRET`: Strong signing secret (required non-default in production)
- `FLAG_HMAC_SECRET`: Strong HMAC secret for flag hashing & dynamic flags (required non-default in production)
- `DATABASE_URL` / `USE_EMBEDDED_PG`: PostgreSQL URI; set `USE_EMBEDDED_PG=false` in production
- `REDIS_URL` / `USE_MEMORY_REDIS`: Redis URI; set `USE_MEMORY_REDIS=false` in production
- `RATE_LIMIT_CHALLENGE_MAX` / `RATE_LIMIT_CHALLENGE_WINDOW_SEC` / `RATE_LIMIT_GLOBAL_MAX` / `RATE_LIMIT_GLOBAL_WINDOW_SEC`

---

## Scripts & Verification

```bash
# Run automated backend security, scoring, team & Socket.io integration tests
npm test

# Typecheck all workspaces
npm run typecheck

# Build all workspaces for production
npm run build
```

---

## Visual Assets, Typography & Audio

- **Typography:** Headings use the rounded display typeface **Fredoka** (loaded via Google Fonts in `index.html`, with `'Plus Jakarta Sans', 'Segoe UI', sans-serif` fallback for offline environments), paired with **Plus Jakarta Sans** for UI/Markdown prose and **JetBrains Mono** (`tabular-nums`) for scores, timers, and flags.
- **Audio & Animations:** Ambient sci-fi music and subtle UI click/feedback tones are generated in-browser via the **Web Audio API** (`src/lib/audio.tsx`) with no external audio file dependencies. Motion effects (`SpaceBackdrop`, `ShipArrivalOverlay`, transitions) automatically simplify under `@media (prefers-reduced-motion: reduce)`.

---

## Production Deployment Guidance (Vercel + Render + Managed DB/Redis)

CTF-Builder is built for local execution out of the box and is **not pre-deployed** to external cloud infrastructure. For a reliable production deployment:

1. **Provision Managed PostgreSQL 16+ & Redis 7+** (e.g., Neon Postgres + Upstash Redis TCP/TLS `rediss://`).
2. **Deploy `server/` to Render (or Railway/Fly.io) using [render.yaml](file:///e:/CTF/render.yaml):**
   - Keeps persistent Socket.io WebSocket rooms running without serverless disconnects.
   - Challenge attachments are stored directly in PostgreSQL (`file_data BYTEA`), so files persist safely across container restarts.
   - Set `NODE_ENV=production`, `USE_EMBEDDED_PG=false`, `USE_MEMORY_REDIS=false`, `DATABASE_URL`, `REDIS_URL`, strong `JWT_SECRET` & `FLAG_HMAC_SECRET`, and `SEED_ON_STARTUP=true` (with custom `SEED_ADMIN_PASSWORD`, `SEED_PLAYER1_PASSWORD`, `SEED_PLAYER2_PASSWORD` for first boot; set back to `false` afterward if desired).
3. **Deploy `client-participant` and `client-admin` to Vercel:**
   - Create two Vercel projects connected to the repository (keep Root Directory `.` so npm workspaces resolve).
   - **Participant project:** Build Command `npm --workspace=client-participant run build`, Output Directory `client-participant/dist`.
   - **Admin project:** Build Command `npm --workspace=client-admin run build`, Output Directory `client-admin/dist`.
   - Set `VITE_API_URL=https://<your-render-service>.onrender.com` (no trailing slash) in both Vercel projects. Both include `vercel.json` SPA rewrites so deep-linking works cleanly.
4. **Update `CORS_ORIGINS` on Render:**
   - Set `CORS_ORIGINS=https://<your-player>.vercel.app,https://<your-admin>.vercel.app` and verify `GET https://<your-api>/api/health` returns `databaseMode: "postgres"` and `cacheMode: "redis"`.
