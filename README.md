# EventShield Incident Workflow v3 — Backend Authority Node

Authority Node backend implementing **EventShield Incident Workflow v3**, designed to run locally as a Wi-Fi LAN Relay / Authority service and pair with the included Supabase PostgreSQL schema (`supabase/migrations/001_init.sql`).

## Key Implemented Rules & Behaviour

- **Awaiting Review Period = 2 Minutes (`120s`)**: Both `T_FEEDBACK` and `T_REVIEW` default to `120` seconds (configurable via `ES_T_FEEDBACK_SECONDS` and `ES_T_REVIEW_SECONDS`).
- **Offline-first & Idempotent Core Packets**: Core ticket packets (~1 KB) can be submitted with a device-generated unguessable Ticket ID (`>= 16` chars). Duplicate packet retries return an ACK without duplicating state; delayed packets are flagged `received_late`.
- **Deterministic Auto-Triage**: Computes `score = severity_weight + type_weight + duplicate_bonus + crowd_bonus` (`P1 >= 60`, `P2 40..59`, `P3 < 40`), detects possible duplicates in the same zone within 5 minutes, alerts commanders at `L2` immediately for `P1`, and auto-opens the ticket's War Room.
- **Zone-Based Nearest Free Volunteer Assignment**: Uses BFS over the venue zone adjacency graph (`zones`) and breaks ties by longest idle time (`last_idle_at`).
- **Critical Fast Path & 112 Hand-off (C4)**: Commanders can verify & dispatch `P1` tickets without waiting for volunteer arrival. External agencies (`POLICE`, `FIRE`) never claim dispatch without a logged confirmation (`MANUAL` or `DEMO`) and provide a prefilled 112 hand-off card (`EXTERNAL_HANDOFF`).
- **Strictly Append-Only `event_log` (C1)**: Enforced by SQLite `BEFORE UPDATE` / `BEFORE DELETE` triggers locally and by RLS + triggers in `supabase/migrations/001_init.sql`.
- **War Room Side Channel**: One room per ticket (shared for merged duplicates), auto-opened for `P1` or manually by commanders, E2EE ciphertext chat + `ROOM_UPDATE` offline packets, expiring signed observer links (timeline only, no chat), and closed/archived automatically when the ticket closes.
- **Reporter No-Login Tracking & Advisory Feedback (C2)**: Rate-limited `/api/track/{ticket_id}` returns plain-language status without exposing phone numbers, photos, or volunteer identities. Feedback never changes ticket state.

## Quick Start (Integrated Frontend + Backend)

1. Install Python dependencies and run the Authority Node (serves both API/WebSockets and the built frontend PWA):

```bash
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

- Web App: `http://localhost:8000/` (SOS form, Public Tracker `/track`, QR Posters `/posters`, Staff Login `/login`, Commander Dashboard `/dashboard`, Responder Tasks `/responder`)
- Interactive OpenAPI docs: `http://localhost:8000/docs`

2. Optional Frontend Development Server (with hot reload proxying `/api` and `/ws` to port `8000`):

```bash
cd frontend
pnpm install
pnpm dev        # starts Vite at http://localhost:5173
pnpm build:web  # rebuilds frontend/apps/web/dist served by FastAPI
```

## Seeded Demo Actors (`POST /api/auth/login`)

| `actor_id` | `role` | `pin` | Zone / Department |
|---|---|---|---|
| `cmd_lead` | `COMMANDER` | `1111` | `BACKSTAGE` |
| `cmd_ops` | `COMMANDER` | `1111` | `BACKSTAGE` |
| `vol_1` | `VOLUNTEER` | `2222` | `GATE_3` |
| `vol_2` | `VOLUNTEER` | `2222` | `MAIN_STAGE` |
| `vol_3` | `VOLUNTEER` | `2222` | `FOOD_COURT` |
| `dept_med` | `INTERNAL_DEPT` | `3333` | `MEDICAL_TENT` (`MEDICAL`) |
| `dept_sec` | `INTERNAL_DEPT` | `3333` | `BACKSTAGE` (`OTHER`) |
