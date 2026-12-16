# Unified Fitness Training

A personal training log for athletes who lift and train for endurance events. Log a run, a ride and a strength session on the same day, then review them together without losing the numbers that matter for each sport.

[Build history and test results](BUILD-LOG.md) · [Next milestones](#next-milestones) · [Local setup](#run-locally)

**Status — multi-athlete prototype.** Sign in to access your training history, profile, plans and connections. Each account has a separate log. Before upgrading an existing database, follow the [first account steps](#upgrading-an-existing-log).

## What works today

| Workflow | What you can do | Current limit |
| --- | --- | --- |
| Accounts | Create an account with email and password, return to your previous screen after signing in and sign out from Settings. | No email verification or password recovery yet. |
| Log Activity | Choose Strength, Run, Bike, Swim, Elliptical, StairMaster or Sauna and record a completed session. | Manual entries are saved when submitted. Use Workout for a timer and a recoverable draft. |
| Active workout | Choose a sport, load a strength template or repeat a workout from searchable history. Pause and resume the timer. | One draft per browser and site address. No GPS recording or cross-device sync. |
| Strength | Compare the last weight and reps for each set, check off sets and see completed volume. Save a named session, review the details and repeat it. | Templates provide one default set pattern per exercise. Repeat a saved workout to reuse different numbers for each set. |
| Running | Record time, distance, pace, run type, heart rate, elevation, treadmill incline, effort and notes. Review mileage and personal records. | Strava import is manual and run-focused. Live authorization and import still need testing. |
| Cross-training | Record cycling, swimming, elliptical, StairMaster and sauna sessions with duration, optional effort and notes. | Optional distances use miles. No automatic GPS, lap or stair counts. |
| Review | **Dashboard** shows a swipeable seven-day view and five recent activities. **Calendar** separates planned sessions from completed workouts. | Scheduled sessions stay out of totals and records. Use **Progress** for long-term charts. |
| Plans | Outline a custom plan, scan a document or choose one of seven presets ordered by profile fit. | Detailed custom programming covers up to a month ahead. Presets provide phase targets. |
| Device imports | Review activities from Garmin Connect or COROS and save selected summaries. | Imports run on request. Account previews cover up to 10 recent activities from the last seven days. Files work without connecting a device account. |

For spreadsheet analysis, open [run CSV](http://127.0.0.1:5173/api/export/runs) or [lift CSV](http://127.0.0.1:5173/api/export/lifts) while the app is running locally. Automatic device sync, Google Sheets sync, a spreadsheet editor and a VO₂ max chart are still open work.

## Log and review an activity

[Log Activity](http://127.0.0.1:5173/activities/new) opens the same seven choices as Quick start. Choose a sport to enter a completed session without starting a timer. On a phone, look for **+ Log Activity** at the top. On a larger screen, use the sidebar. The activity dropdown above the form lets you change sports. Leaving the page clears an unsaved manual entry.

- [Workout → History](http://127.0.0.1:5173/workout?tab=history) combines every activity in date order. Select an activity or search by exercise, workout, date or notes. Open a row for more details or to delete it after confirmation. **View sets** opens a strength session. Use **Repeat** to start a fresh version. While the timer is active, you can browse past workouts and return to the current session without replacing it.
- [Progress → Trends](http://127.0.0.1:5173/progress) has an activity dropdown and a timeframe. Running and strength show all-time totals above weekly mileage and volume. Strength also has an exercise filter for the chart. Other activities show totals for the selected weeks. **Plans** stays separate.
- [PRs](http://127.0.0.1:5173/prs) offers six activities. Running keeps its distance benchmarks and strength shows records by exercise. Other endurance sessions show longest duration, farthest recorded distance and best full-session average speed, or pace per 100 yards for swimming. Speed and pace need a recorded distance. Sauna remains in logging, history and trends. It has no PR category.

## Try an active workout

Open [Start workout](http://127.0.0.1:5173/workout) from the dashboard. The timer starts when you choose a quick start or confirm a template or previous workout.

- **Start from scratch** with Strength, Run, Bike, Swim, Elliptical, StairMaster or Sauna. For a lift, name your workout, then add a familiar exercise or type a custom name. For a run, enter miles before saving. Other sports can be timed without a distance.
- **Use a template** to load planned sets, weights and reps. Create one under **Workout → New template**. Choose **Manage templates** to edit existing routines.
- **Repeat a workout** under **History**. Search by workout, exercise, date or notes. Strength repeats copy the saved sets with fresh checkboxes. For endurance, the earlier time and distance are shown as a reference. Enter the new distance yourself.

The **Previous** column shows the most recent saved sets for that exercise on or before the session’s start date. Exercise matching ignores case and extra spaces. A previous set can come from a different workout than the one you chose to repeat. Tap its numbers to copy them, or expand **Last** to read the whole exercise. Use 0 lb for bodyweight. Effort (RPE) is optional and ranges from 1 to 10.

Check each completed set. Only checked sets contribute to progress, volume and the saved workout. **Finish** pauses the clock for review. **Go back** restores the prior timer state. **Save workout** writes a new record and leaves the original template or session unchanged. Use **Log Activity** to add an earlier workout.

The browser saves a draft for the signed-in athlete as you edit. If your session expires, sign back into the same account to resume. Signing out or switching athletes removes the draft on this device. Return from the banner on another screen or reopen the same site in the same browser profile. A running timer includes time away. A paused timer stays paused. If saving fails, keep the draft and retry. Clearing site data removes the draft. A server connection is required to save to history.

## Settings and profile

Open [Settings](http://127.0.0.1:5173/settings) from the sidebar or use the gear above the dashboard on a phone. Each section has its own link.

| Section | What it controls | Where it is saved |
| --- | --- | --- |
| [Dashboard](http://127.0.0.1:5173/settings) | Choose one or more activities for **At a glance**. The dashboard’s **Customize** button opens the same choices in place. | Select **Save changes** to update the training profile. |
| [Appearance](http://127.0.0.1:5173/settings/appearance) | **Dark** is the default. **Light** uses a light background and **System** follows the device, including changes while the app is open. | The current browser remembers changes immediately. |
| [Notifications](http://127.0.0.1:5173/settings/notifications) | Choose workout reminders, activity import alerts and weekly summaries for future mobile support. All start off. No alerts are sent or scheduled. | Select **Save preferences** to update the training profile. |
| [Connected apps](http://127.0.0.1:5173/settings/connected-apps) | Review Garmin or COROS activities, choose files, or import Strava runs for the last 30, 60 or 90 days. Disconnecting preserves imported workouts. | Garmin and COROS connections are temporary. Strava uses server credentials and a database connection record. |

In Dashboard settings, **Reset to defaults** selects running and lifting. **Discard changes** restores the saved selection. In the matching dashboard dialog, **Cancel** leaves the saved selection alone.

Running charts show miles. Lifting charts show pounds lifted. Cycling, swimming, elliptical, StairMaster and sauna charts show time. Each chart shows today and the six previous local dates. Swipe, use the arrows or select a dot to change charts. The summary uses the same seven dates. The workout count and recent activity include every sport. **Progress → Trends** offers four weeks, twelve weeks, six months and one year.

Open [Profile](http://127.0.0.1:5173/profile) to add a display name, set favorites and adjust your training goals. The dashboard greets you by first name and the profile button shows your initials. Choose **Use profile favorites** in Settings to copy your favorites into the dashboard. You can change either list independently afterward. Profile settings are private to your account. Theme choice stays with the browser.

## Build a training plan

1. Open [Progress → Plans](http://127.0.0.1:5173/progress?tab=plans) and choose **New Plan**. Enter a name, focus, start and target date. Both dates count. Seven days make one week, and an eighth day starts week two. Without a target, enter a duration from 1 to 104 weeks.
2. Choose **Build outline**. Name the first phase, then use **Add phase** to split it. Adjust the end weeks and add optional volume estimates and goals. Every week belongs to one phase.
3. Choose **Schedule sessions**. Program one day, one to four weeks, or one calendar month at a time. The window starts today or on the plan start, whichever is later. It stops at the target. A month starting December 16 runs through January 15. When the corresponding date is missing, the window stops on the last day of the next month.
4. Select dates and add a session name and activity. Start time, duration and details are optional. Leave rest days empty. Save the plan and return through **Edit plan & schedule** as the window advances. Narrowing the window preserves other saved sessions. Use the outline for longer-range estimates.
5. On [Calendar](http://127.0.0.1:5173/calendar), dashed entries are planned. Select a date to review them alongside completed training. Record the actual workout separately through **Workout** or **Log Activity**.

### Review a document

In the custom builder, **Scan plan** accepts pasted text, plain text files, CSV, TSV, Markdown, PDF, JPG, PNG and WebP. Use printed English, up to 12 MB, 15 PDF pages and 50,000 characters. Text extraction and optical character recognition run locally in the browser. Only approved fields go into the draft. The document itself stays on the device.

Use one workout per line, for example `2027-03-01 07:30 Easy run 30 min`. For a weekly schedule, provide the first day of week one. Check the text, dates, duration and selected sessions before choosing **Use in custom plan**. Complex tables, handwriting, intervals and lines with multiple activities can need manual corrections. Only dates within the programming window become scheduled sessions.

Plan checks compare detected activities and the busiest seven days with your profile. These are transparent rules and prompts for review. There is no model training, medical assessment or automatic load adjustment.

### Import from Garmin or COROS

Open [Settings → Connected apps](http://127.0.0.1:5173/settings/connected-apps) on your own trusted machine. Select the activities you want before saving. An existing import is blocked, and a possible match to an older manual or Strava record starts unchecked. Reassign unknown sports during review. Imported strength summaries include duration without fabricated sets or weights.

- **Files** require only your training log account. Choose up to 25 unzipped FIT, TCX or GPX files at a time, each up to 16 MB and 100 activities. The browser reads files locally and sends selected summaries to the log. GPX distance is estimated from track points. GPS tracks are not saved.
- **Garmin Connect** uses the [Personal API](https://developer.garmin.com/gc-developer-program/personal/personal-faq/) for your own data. Enter a personal API key in the local app. The server exchanges the key for an access token and discards the key. Disconnect to forget the token. Manage or revoke keys in Garmin Connect.
- **COROS** opens [COROS authorization](https://support.coros.com/hc/en-us/articles/53181619102996-Build-on-COROS-MCP) with PKCE. The server uses the [activity tools](https://github.com/coroslab/COROS-MCP/blob/main/docs/en/tools.md) to read summaries and may request FIT data when details are missing. These requests count toward COROS limits. Disconnect also requests revocation.
- Account imports are manual. Click **Review activities** after connecting. Garmin and COROS access is bound to the athlete, current sign-in and browser. These connections stay in memory for up to 24 hours. Strava is stored per account in the database. Restarting the API clears these connections. The default local origins are `http://127.0.0.1:5173` and `http://localhost:5173`. Set `UFT_APP_ORIGIN` to one exact trusted origin without a trailing slash for another port or an HTTPS deployment. The COROS callback path is `/api/devices/coros/callback`.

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

Open [Create account](http://127.0.0.1:5173/create-account). Use an email address and a password of 12 to 256 characters. A fresh database starts with an empty log for each signup. Sign out from **Settings**. Vite forwards `/api` to Express on port 8080. [Check API health](http://127.0.0.1:5173/api/healthz) if the dashboard is blank. Stop both servers with **Ctrl+C**. For later sessions, set `DATABASE_URL` and run `pnpm dev` from the app directory.

### Upgrading an existing log

1. Finish and save any active workout first. Old browser drafts have no owner and are removed on first sign-in. Stop the old server and back up the database. Set `DATABASE_URL` to that database. Reserve schema push for empty databases. The post-merge hook only installs dependencies.
2. Apply any missing migrations through [0004](lib/db/migrations/0004_plan_programming.sql) in order. Skip these commands if already at 0004.

  ```sh
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0001_active_workouts.sql
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0002_profile_settings.sql
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0003_notification_preferences.sql
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0004_plan_programming.sql
  ```

3. Run [0005_accounts.sql](lib/db/migrations/0005_accounts.sql) once, using the original athlete’s email in place of the example. This transaction assigns existing data to one owner. It can safely be rerun. If you omit the email setting, the owner starts as `owner@bootstrap.invalid` and the first successful claim sets the address.

  ```sh
  export UFT_BOOTSTRAP_EMAIL="owner@example.com"
  PGOPTIONS="-c uft.bootstrap_email=$UFT_BOOTSTRAP_EMAIL" psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0005_accounts.sql
  ```

4. Generate a random one-time code with `openssl rand -hex 32`. Store it privately as `UFT_BOOTSTRAP_TOKEN` in the API environment and give it only to the owner. Start the updated app. Under **Create account**, submit the owner’s email and a new password, then enter the setup code when prompted. All signups require this claim until the owner has signed up. Without a code of at least 32 characters the log stays locked.
5. Verify the original history and profile, remove `UFT_BOOTSTRAP_TOKEN` from the API environment and restart. Other athletes can now create empty accounts. If the old database had multiple Strava connections, only the newest remains active. The others are retained in the restricted `strava_tokens_legacy` table. Treat the database and backups as sensitive.

### Deployment and checks

- Serve the UI and `/api` from one HTTPS origin. Set `NODE_ENV=production` and `UFT_APP_ORIGIN` to the exact origin. A reverse proxy must overwrite forwarded client addresses. Set `UFT_TRUSTED_PROXIES` only to the explicit IP addresses or networks of trusted proxies, separated by commas. By default the server uses the direct peer IP.
- Passwords use Argon2id. A random HttpOnly, SameSite=Lax cookie expires in 30 days and uses Secure in production. Only the token digest is stored in PostgreSQL. Login and signup share in-memory limits of eight attempts per email and forty per IP per 15 minutes. Use shared rate limiting and shared OAuth state before scaling beyond one API process.
- Local logging works without a Strava account. The optional flow reads `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET` on the server. The default local callback is `http://127.0.0.1:5173/api/strava/callback`. Authorization returns to **Settings → Connected apps**. **Setup required** means the server cannot start authorization yet. Keep tokens, credentials, database backups and personal workout exports out of Git.
- `pnpm test` checks calendar dates, timer continuity, draft recovery, copying workouts, completed sets, save payloads, settings, rolling totals, combined history, sport filters, records, plan dates, document parsing and activity imports. `pnpm run build` runs the workspace type checks and builds the API, web app and Replit mockup sandbox. These checks need no database.
- For [API regression tests](artifacts/api-server/test/active-workouts.test.mjs), set `UFT_TEST_POSTGRES_URL` to a local maintenance connection such as `postgresql://127.0.0.1:5432/template1` with permission to create databases. Run `node --test artifacts/api-server/test/*.test.mjs`. Provider tests use simulated responses. The test creates an isolated database, starts a separate API on a free port and drops the test database afterward. It skips when the variable is absent.

## Next milestones

1. **Link plans to results.** Start a workout from a scheduled session, attach a template, skip it or link it to a completed entry. A scheduled 45-minute ride that took 38 minutes should count as one ride and 38 minutes.
2. **Extend the activity history.** Add editing and export across all sports to the searchable workout history. Preserve pace and distance for endurance, sets and load for strength, and time for recovery. Add background sync after validating real provider accounts and choosing a durable credential store.
3. **Make progress interpretable.** Add a VO₂ max trend only when an estimate has a known source, date, sport and units. Show missing data honestly. Keep running, cycling and lifting metrics distinct.
4. **Turn goals into scheduled sessions.** Use availability, recent training, equipment and event dates to select and scale reviewed plans. Show the proposed week before adding it to the calendar.
5. **Add account recovery.** Verify email ownership and support password resets that revoke open sessions. Validate live provider connections with multiple accounts.

## Code map

| Location | Responsibility |
| --- | --- |
| [Training log](artifacts/training-log/src/) | React, Vite, Tailwind, React Query, FullCalendar and Recharts |
| [Settings](artifacts/training-log/src/pages/settings.tsx) | Dashboard controls, browser theme, future mobile notification preferences and connected services |
| [Log Activity](artifacts/training-log/src/pages/activities-new.tsx) | Manual activity picker, sport-specific forms and saved session links |
| [Active workout](artifacts/training-log/src/workout/) | Timer, draft, templates, searchable history, strength checklist and finish review |
| [Activity statistics](artifacts/training-log/src/lib/activity-stats.ts) | Weekly summaries and records for cross-training and recovery |
| [Planning rules](lib/planning/src/index.ts) | Shared date math, phase coverage and programming limits |
| [Plan builder](artifacts/training-log/src/components/plan-builder.tsx) | Goals, outlines, schedules and document review |
| [Device connections](artifacts/api-server/src/routes/devices.ts) | Garmin and COROS authorization, temporary sessions and previews |
| [API routes](artifacts/api-server/src/routes/) | Express routes, history, totals, templates, plans and Strava |
| [Database schema](lib/db/src/schema/) | PostgreSQL tables defined with Drizzle |
| [OpenAPI contract](lib/api-spec/openapi.yaml) | Contract for generated clients and validation. Some routes, including templates, plans, calendar, records and Strava, use direct requests. |
| [Original Replit notes](replit.md) | Historical notes under the early name AthleteLog. Use this README for current setup. |

Run `pnpm --filter @workspace/api-spec run codegen` after changing the contract. Keep generated clients and validators in sync. Add a dated entry to [the build log](BUILD-LOG.md) with each milestone, including the change, evidence, limitations and next step.
