# Unified Fitness Training

A personal training log for athletes who lift and train for endurance events. Log a run, a ride and a strength session on the same day, then review them together without losing the numbers that matter for each sport.

[Build history and test results](BUILD-LOG.md) · [Next milestones](#next-milestones) · [Local setup](#run-locally)

**Status — single-athlete prototype.** The app stores one shared training history, profile and Strava connection. Keep it on a trusted machine with a private development database. Anyone who can reach the API can access the same records. The GitHub project contains source code and documentation only.

## What works today

| Workflow | What you can do | Current limit |
| --- | --- | --- |
| Log Activity | Choose Strength, Run, Bike, Swim, Elliptical, StairMaster or Sauna and record a completed session. | Manual entries are saved when submitted. Use Workout for a timer and a recoverable draft. |
| Active workout | Choose a sport, load a strength template or repeat a workout from searchable history. Pause and resume the timer. | One draft per browser and site address. No GPS recording or cross-device sync. |
| Strength | Compare the last weight and reps for each set, check off sets and see completed volume. Save a named session, review the details and repeat it. | Templates provide one default set pattern per exercise. Repeat a saved workout to reuse different numbers for each set. |
| Running | Record time, distance, pace, run type, heart rate, elevation, treadmill incline, effort and notes. Review mileage and personal records. | Strava import is manual and run-focused. Live authorization and import still need testing. |
| Cross-training | Record cycling, swimming, elliptical, StairMaster and sauna sessions with duration, optional effort and notes. | Optional distances use miles. No automatic GPS, lap or stair counts. |
| Review | **Dashboard** combines five recent activities with your choice of weekly charts. **Calendar** groups recorded workouts by day. | Calendar entries represent logged activity. Future-dated logs can affect totals. Use **View all** to open the full history, including during a timed workout. |
| Plans | Under **Progress → Plans**, build a custom plan or choose from seven presets. Profile preferences influence the order. | Presets produce phase targets. They do not create individual scheduled workouts or adjust load to your training history. |

For spreadsheet analysis, open [run CSV](http://127.0.0.1:5173/api/export/runs) or [lift CSV](http://127.0.0.1:5173/api/export/lifts) while the app is running locally. Garmin Connect and Google Sheets sync, a spreadsheet editor and a VO₂ max chart are still open work.

## Log and review an activity

[Log Activity](http://127.0.0.1:5173/activities/new) opens the same seven choices as Quick start. Choose a sport to enter a completed session without starting a timer. On a phone, look for **+ Log Activity** at the top. On a larger screen, use the sidebar. The activity dropdown above the form lets you change sports. Leaving the page clears an unsaved manual entry.

- [Workout → History](http://127.0.0.1:5173/workout?tab=history) combines every activity in date order. Select an activity or search by exercise, workout, date or notes. Open a row for more details or to delete it after confirmation. **View sets** opens a strength session. Use **Repeat** to start a fresh version. While the timer is active, you can browse past workouts and return to the current session without replacing it.
- [Progress → Trends](http://127.0.0.1:5173/progress) has an activity dropdown and a timeframe. Running and strength show all-time totals above weekly mileage and volume. Strength also has an exercise filter for the chart. Other activities show totals for the selected weeks. **Plans** stays separate.
- [PRs](http://127.0.0.1:5173/prs) uses the same activity choices. Running keeps its distance benchmarks and strength shows records by exercise. Other endurance sessions show longest duration, farthest recorded distance and best full-session average speed, or pace per 100 yards for swimming. Speed and pace need a recorded distance. Sauna shows how often you logged a session, without ranking time in the heat.

## Try an active workout

Open [Start workout](http://127.0.0.1:5173/workout) from the dashboard. The timer starts when you choose a quick start or confirm a template or previous workout.

- **Start from scratch** with Strength, Run, Bike, Swim, Elliptical, StairMaster or Sauna. For a lift, name your workout, then add a familiar exercise or type a custom name. For a run, enter miles before saving. Other sports can be timed without a distance.
- **Use a template** to load planned sets, weights and reps. Create one under **Workout → New template**. Choose **Manage templates** to edit existing routines.
- **Repeat a workout** under **History**. Search by workout, exercise, date or notes. Strength repeats copy the saved sets with fresh checkboxes. For endurance, the earlier time and distance are shown as a reference. Enter the new distance yourself.

The **Previous** column shows the most recent saved sets for that exercise on or before the session’s start date. Exercise matching ignores case and extra spaces. A previous set can come from a different workout than the one you chose to repeat. Tap its numbers to copy them, or expand **Last** to read the whole exercise. Use 0 lb for bodyweight. Effort (RPE) is optional and ranges from 1 to 10.

Check each completed set. Only checked sets contribute to progress, volume and the saved workout. **Finish** pauses the clock for review. **Go back** restores the prior timer state. **Save workout** writes a new record and leaves the original template or session unchanged. Use **Log Activity** to add an earlier workout.

The browser saves a draft as you edit. Return from the banner on another screen or reopen the same site in the same browser profile. A running timer includes time away. A paused timer stays paused. If saving fails, keep the draft and retry. Clearing site data removes the draft. A server connection is required to save to history.

## Settings and profile

Open [Settings](http://127.0.0.1:5173/settings) from the sidebar or use the gear above the dashboard on a phone. Each section has its own link.

| Section | What it controls | Where it is saved |
| --- | --- | --- |
| [Dashboard](http://127.0.0.1:5173/settings) | Choose one or more activities for **At a glance**. The dashboard’s **Customize** button opens the same choices in place. | Select **Save changes** to update the training profile. |
| [Appearance](http://127.0.0.1:5173/settings/appearance) | **Dark** is the default. **Light** uses a light background and **System** follows the device, including changes while the app is open. | The current browser remembers changes immediately. |
| [Notifications](http://127.0.0.1:5173/settings/notifications) | Choose workout reminders, activity import alerts and weekly summaries for future mobile support. All start off. No alerts are sent or scheduled. | Select **Save preferences** to update the training profile. |
| [Connected apps](http://127.0.0.1:5173/settings/connected-apps) | Connect Strava, import runs for the last 30, 60 or 90 days, or disconnect. Disconnecting preserves imported runs. | The server stores the connection. Strava requires server credentials. |

In Dashboard settings, **Reset to defaults** selects running and lifting. **Discard changes** restores the saved selection. In the matching dashboard dialog, **Cancel** leaves the saved selection alone.

Running charts show miles. Lifting charts show pounds lifted. Cycling, swimming, elliptical, StairMaster and sauna charts show time. Each chart covers 26 weeks starting on Mondays. The summary follows your selection, while the overall workout count and recent activity still include every sport.

Open [Profile](http://127.0.0.1:5173/profile) to add a display name, set favorites and adjust your training goals. The dashboard greets you by first name and the profile button shows your initials. Choose **Use profile favorites** in Settings to copy your favorites into the dashboard. You can change either list independently afterward. Profile settings belong to the app’s single shared athlete. A display name does not create a separate account.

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

- For a **new database**, use the schema push above. The original Replit post-merge script also runs a schema push.
- For an **existing database**, back it up first. From the app directory apply any missing migrations in order before launching the new server. For a database already running the active workout and profile update, only [0003](lib/db/migrations/0003_notification_preferences.sql) is new. Existing names, goals, dashboard choices and workout history stay in place.

  ```sh
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0001_active_workouts.sql
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0002_profile_settings.sql
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0003_notification_preferences.sql
  ```

- Local logging works without a Strava account. The optional flow reads `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET` on the server. The default local callback is `http://127.0.0.1:5173/api/strava/callback`. Authorization returns to **Settings → Connected apps**. **Setup required** means the server cannot start authorization yet. Keep tokens, credentials, database backups and personal workout exports out of Git.
- `pnpm test` checks calendar dates, timer continuity, draft recovery, copying workouts, completed sets, save payloads, settings, weekly activity totals, combined history, sport filters and personal records. `pnpm run build` runs the workspace type checks and builds the API, web app and Replit mockup sandbox. These checks need no database.
- For [API regression tests](artifacts/api-server/test/active-workouts.test.mjs), set `UFT_TEST_POSTGRES_URL` to a local maintenance connection such as `postgresql://127.0.0.1:5432/template1` with permission to create databases. Run `node --test artifacts/api-server/test/active-workouts.test.mjs`. The test creates an isolated database, starts a separate API on a free port and drops the test database afterward. It skips when the variable is absent.

## Next milestones

1. **Separate plans from results.** Schedule a type, date, local start time, duration and optional template. Move, skip or complete a session without changing historical totals. Link a completed workout back to the planned one. A scheduled 45-minute ride that took 38 minutes should count as one ride and 38 minutes.
2. **Extend the activity history.** Add editing and export across all sports to the searchable workout history. Preserve pace and distance for endurance, sets and load for strength, and time for recovery. Check imported activities for duplicates.
3. **Make progress interpretable.** Add a VO₂ max trend only when an estimate has a known source, date, sport and units. Show missing data honestly. Keep running, cycling and lifting metrics distinct.
4. **Turn goals into scheduled sessions.** Use availability, recent training, equipment and event dates to select and scale reviewed plans. Show the proposed week before adding it to the calendar.

Before inviting another athlete, add sign-in, per-athlete data ownership, authorization checks and isolated integration tokens. Confirm that one account cannot read or change another account’s history.

## Code map

| Location | Responsibility |
| --- | --- |
| [Training log](artifacts/training-log/src/) | React, Vite, Tailwind, React Query, FullCalendar and Recharts |
| [Settings](artifacts/training-log/src/pages/settings.tsx) | Dashboard controls, browser theme, future mobile notification preferences and connected services |
| [Log Activity](artifacts/training-log/src/pages/activities-new.tsx) | Manual activity picker, sport-specific forms and saved session links |
| [Active workout](artifacts/training-log/src/workout/) | Timer, draft, templates, searchable history, strength checklist and finish review |
| [Activity statistics](artifacts/training-log/src/lib/activity-stats.ts) | Weekly summaries and records for cross-training and recovery |
| [API routes](artifacts/api-server/src/routes/) | Express routes, history, totals, templates, plans and Strava |
| [Database schema](lib/db/src/schema/) | PostgreSQL tables defined with Drizzle |
| [OpenAPI contract](lib/api-spec/openapi.yaml) | Contract for generated clients and validation. Some routes, including templates, plans, calendar, records and Strava, use direct requests. |
| [Original Replit notes](replit.md) | Historical notes under the early name AthleteLog. Use this README for current setup. |

Run `pnpm --filter @workspace/api-spec run codegen` after changing the contract. Keep generated clients and validators in sync. Add a dated entry to [the build log](BUILD-LOG.md) with each milestone, including the change, evidence, limitations and next step.
