# Unified Fitness Training

A personal training log for athletes who lift and train for endurance events. Log a run, a ride and a strength session on the same day, then review them together without losing the numbers that matter for each sport.

[Build history and test results](BUILD-LOG.md) · [Next milestones](#next-milestones) · [Local setup](#run-locally)

**Status — single-athlete prototype.** The app stores one shared training history, profile and Strava connection. Keep it on a trusted machine with a private development database. Anyone who can reach the API can access the same records. The GitHub project contains source code and documentation only.

## What works today

| Workflow | What you can do | Current limit |
| --- | --- | --- |
| Strength | Open **Lifts → Templates**, create a routine, then load it in **Log Lift**. Edit weight, reps and effort per set. Review volume and estimated one-rep max. | A template repeats each exercise’s default set. Updating defaults copies the last set. There is no active timer, set checklist or previous-session column yet. |
| Running | Record time, distance, pace, run type, heart rate, elevation, treadmill incline, effort and notes. Review mileage and personal records. | Strava import is manual and run-focused. Live authorization and import still need testing. |
| Cross-training | Record cycling, swimming, elliptical, StairMaster and sauna sessions with duration, optional effort and notes. | These share a form and appear in history. Detailed sport-specific charts are limited. |
| Review | **Dashboard** combines five recent activities with running and lifting charts. **Calendar** groups recorded workouts by day. | Calendar entries represent logged activity. Future-dated logs can affect totals. **View all** opens the runs and cross-training list, leaving lifts in their own list. |
| Plans | Under **Progress → Plans**, build a custom plan or choose from seven presets. Profile preferences influence the order. | Presets produce phase targets. They do not create individual scheduled workouts or adjust load to your training history. |

For spreadsheet analysis, open [run CSV](http://127.0.0.1:5173/api/export/runs) or [lift CSV](http://127.0.0.1:5173/api/export/lifts) while the app is running locally. Garmin Connect and Google Sheets sync, a spreadsheet editor and a VO₂ max chart are still open work.

## Run locally

Use **Node.js 24**, **pnpm 10.33.0** and a running **PostgreSQL 16** server. Start in the repository root. The example assumes your local PostgreSQL role can create a database and sign in on localhost. If your setup requires a password, supply the connection URL in your shell or secret manager.

```sh
cd Unified-Fitness-Training-App
pnpm install --frozen-lockfile
createdb -h 127.0.0.1 uft_dev
export DATABASE_URL="postgresql://127.0.0.1:5432/uft_dev"
pnpm --filter @workspace/db run push
pnpm dev
```

Open [the dashboard](http://127.0.0.1:5173/). Vite forwards `/api` to Express on port 8080. [Check API health](http://127.0.0.1:5173/api/healthz) if the dashboard is blank. Stop both servers with **Ctrl+C**. For later sessions, set `DATABASE_URL` and run `pnpm dev` from the app directory.

- Run the schema push only against a new or backed-up development database. It changes the schema. The original Replit post-merge script also runs a schema push.
- Local logging works without a Strava account. The optional flow reads `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET` on the server. The local callback is `http://127.0.0.1:5173/api/strava/callback`. Keep tokens, credentials, database backups and personal workout exports out of Git.
- `pnpm test` checks calendar dates and lifting volume. `pnpm run build` runs the workspace type checks and builds the API, web app and Replit mockup sandbox. These checks need no database.

## Next milestones

1. **Make the lift log usable between sets.** Start a template, see elapsed time and completed sets, and compare each set with the last completed session for that exercise. Resume after locking the phone or reloading. Save only completed work, once, with duration. Keep quick entry for workouts logged afterward.
2. **Separate plans from results.** Schedule a type, date, local start time, duration and optional template. Move, skip or complete a session without changing historical totals. Link a completed workout back to the planned one. A scheduled 45-minute ride that took 38 minutes should count as one ride and 38 minutes.
3. **Unify the activity history.** Give every modality a detail view, filters and an editable table with export. Preserve pace and distance for endurance, sets and load for strength, and time for recovery. Check imported activities for duplicates.
4. **Make progress interpretable.** Add a VO₂ max trend only when an estimate has a known source, date, sport and units. Show missing data honestly. Keep running, cycling and lifting metrics distinct.
5. **Turn goals into scheduled sessions.** Use availability, recent training, equipment and event dates to select and scale reviewed plans. Show the proposed week before adding it to the calendar.

Before inviting another athlete, add sign-in, per-athlete data ownership, authorization checks and isolated integration tokens. Confirm that one account cannot read or change another account’s history.

## Code map

| Location | Responsibility |
| --- | --- |
| [Training log](artifacts/training-log/src/) | React, Vite, Tailwind, React Query, FullCalendar and Recharts |
| [API routes](artifacts/api-server/src/routes/) | Express routes, history, totals, templates, plans and Strava |
| [Database schema](lib/db/src/schema/) | PostgreSQL tables defined with Drizzle |
| [OpenAPI contract](lib/api-spec/openapi.yaml) | Contract for generated clients and validation. Some routes, including templates, plans, calendar, records and Strava, use direct requests. |
| [Original Replit notes](replit.md) | Historical notes under the early name AthleteLog. Use this README for current setup. |

Run `pnpm --filter @workspace/api-spec run codegen` after changing the contract. Keep generated clients and validators in sync. Add a dated entry to [the build log](BUILD-LOG.md) with each milestone, including the change, evidence, limitations and next step.
