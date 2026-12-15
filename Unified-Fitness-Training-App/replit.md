# AthleteLog

A full-stack personal training log for ultra runners and strength athletes — log runs and lifts fast, track progress over time.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server
- `pnpm --filter @workspace/training-log run dev` — run the frontend (uses PORT from workflow)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run typecheck:libs` — rebuild lib declarations (run this after changing lib/db/src/schema/)
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- Frontend: React + Vite + Tailwind CSS v4 + shadcn/ui + Recharts + Framer Motion
- API: Express 5 (OpenAPI-first, Orval codegen)
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- Fonts: Outfit (UI) + Space Mono (metrics/numbers)

## Where things live

- `lib/api-spec/openapi.yaml` — single source of truth for all API contracts
- `lib/db/src/schema/` — Drizzle table definitions (runs, lift_sessions, exercises, lift_sets)
- `artifacts/api-server/src/routes/` — Express route handlers (runs.ts, lift-sessions.ts, dashboard.ts)
- `artifacts/training-log/src/` — React frontend (pages: Dashboard, Runs, Lifts, Progress)
- `lib/api-client-react/src/generated/` — generated React Query hooks (do not hand-edit)
- `lib/api-zod/src/generated/` — generated Zod validation schemas (do not hand-edit)

## Architecture decisions

- OpenAPI-first: spec in `lib/api-spec/openapi.yaml` gates all codegen; never hand-write hook types
- Drizzle `numeric` columns come back as strings from pg driver — always `parseFloat()` before arithmetic
- `date` columns use `mode: "string"` to preserve YYYY-MM-DD without timezone shift
- Stats endpoints compute everything server-side from raw rows (no materialized views) — fine for personal use
- Epley formula for estimated 1RM: `weight × (1 + reps / 30)`

## Product

- **Dashboard**: weekly mileage, weekly tonnage, workouts count, recent activity feed
- **Runs**: log with distance, duration, type, HR, elevation, RPE, notes; auto-calculated pace
- **Lifts**: session-based log with dynamic exercises and sets; per-set tonnage calculated live
- **Progress**: weekly mileage trend chart, weekly tonnage trend chart, per-exercise bests with estimated 1RM
- **Export**: CSV download for runs and lift sessions

## User preferences

_Populate as you build._

## Gotchas

- After adding new schema files to `lib/db/src/schema/`, run `pnpm run typecheck:libs` before checking the API server — stale lib declarations cause TS2305 errors on table imports
- Always run codegen after changing `lib/api-spec/openapi.yaml` before touching server or frontend code

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
