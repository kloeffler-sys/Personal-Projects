# Unified Fitness Training · Build log

[Project overview](README.md) · [Roadmap](README.md#next-milestones)

## Replit development

The export contained eleven Git commits. Dates below use the original UTC timestamps. Commit IDs in this table refer to the local Replit history. The first GitHub commit is a clean snapshot of the final revision.

| Date in 2026 | Replit revisions | Milestone |
| --- | --- | --- |
| July 8 | `78be837` | Set up the pnpm workspace, Express health route, API generation, database package and mockup sandbox. |
| July 9 | `299db95`, `ac67c94` | Added the training log, run and lift APIs, dashboard and progress pages. Refined the dashboard layout. |
| July 9 | `fe43392` | Added Strava authorization, token storage and a run import path. |
| July 15 | `a1dbeca` | Added lift templates and exercise selection, the calendar, personal records, plans and phase tables. |
| August 5 | `319f2d5`, `0b6b430`, `e991af4`, `c320b3c` | Revised the dashboard, lift history, progress view and template controls. |
| November 30 | `4543b26` | Added the athlete profile, other activities, treadmill fields and cross-training entries in the calendar and dashboard. |
| December 1 | `4998595` | Added dashboard progress charts and moved Strava connection controls to the profile. This was the last exported revision. |

## December 15, 2026 · GitHub baseline

The project moved into its own folder in **kloeffler-sys/Personal-Projects**. The original Replit revision was `49985956be8fcb08d6470269f0050fdaa3ad161c`.

- [Original application snapshot](https://github.com/kloeffler-sys/Personal-Projects/tree/02d3b56a33c479d3aa4cec2bbc74d11913417649/Unified-Fitness-Training-App) preserves 266 tracked files. The pasted prompt, two private agent notes and local Git history stayed out of the public copy. No training database was part of the export.
- [Local development setup](https://github.com/kloeffler-sys/Personal-Projects/commit/f543621e6d388ae105f76894a6e072f33040326a) restores platform-specific tools excluded by Replit’s dependency overrides. The original type checks passed, but the build could not load Rollup on Apple silicon. The revised workspace pins pnpm, uses loopback addresses for local development and routes the browser and API through one origin.
- [Workout logging fixes](https://github.com/kloeffler-sys/Personal-Projects/commit/ac7a98c69de121ab8f7416fdfd2d113e6ddce69a) correct local calendar dates and live volume. The template indicator now stays inline so it cannot cover **Save Session**. A failed template update reports that the session was saved separately.

### What the first workout test revealed

A sample template contained three sets of five back squats at 135 lb and two sets of eight Romanian deadlifts at 115 lb. Changing the final squat set to 145 lb added 50 lb. The form still showed 3,865 lb while the saved session showed 3,915 lb. The detail view also showed December 14 for a session entered on December 15.

After the fix, the form updated to **3,915 lb** before saving. The saved session showed **Tuesday, December 15** and the same volume. The lift list and personal records also displayed the correct local day. Updating template defaults and declining to update them were both exercised.

### Verification

The checks used synthetic records in an isolated PostgreSQL 16.16 database on an Apple silicon Mac with Node 24.22.3 and pnpm 10.33.0.

| Check | Result |
| --- | --- |
| Install and build | Frozen dependency install, workspace type checks and production builds passed. Vite warned about a large frontend bundle and a tooltip source map. |
| Automated regression tests | Three tests passed in each of America/Chicago, UTC and Pacific/Auckland. They cover local form defaults, saved dates and set edits. |
| Mixed training day | A 3.25-mile run in 26 minutes, a 1,950 lb lift and a 45-minute ride appeared as three workouts. Dashboard mileage, tonnage and calendar entries matched. A zero-minute swim was rejected. |
| Template and history | Loaded five sets, changed a weight, saved and read the workout back in the browser. Checked the form at 390 px wide. Both CSV endpoints returned the expected sample records. |
| Plans | The API listed seven presets. A Hybrid Athlete plan saved with Base, Build, Peak and Taper phases and did not increase the workout count. |
| Strava | Verified disconnected status and rejection of an import without a connection. No live account, OAuth exchange or real activity import was tested. |

### Open questions for the next build

- **Workout continuity.** Loading a template copies defaults. The next version should keep actual previous sets visible, save an in-progress draft, measure elapsed time and record only completed sets. Test refresh, partial completion and retrying a save.
- **Planning accuracy.** A dated log already counts toward totals, even if it is in the future. Create a separate scheduled session and link it to the result. The plan API currently caps the week number at the final week, so the Progress view cannot detect completion using its current comparison.
- **Plan quality.** The existing endurance presets use a common 35-mile peak. Profile-based ordering changes which preset appears first. It does not establish that the workload fits the athlete. Review progression and recovery before recommending daily workouts.
- **Shared use.** The prototype has a single profile and shared training records. Keep it private until account isolation and integration handling have been tested.

## December 15, 2026 · Active workout log

A workout can start from a template, a saved session or one of seven quick starts. The session timer uses elapsed time and excludes pauses. One browser draft holds the timer state, notes, exercise order and unfinished sets. Returning to the dashboard shows a link back to the session. A second start cannot silently replace an active workout.

Strength sessions now have names, a checklist and a progress bar. Each exercise shows the last saved weights and reps independently of the selected template. A previous set can be copied with one tap. Completing the workout records only checked sets, renumbers them within each exercise and excludes skipped exercises. Earlier workouts and template defaults stay unchanged.

The API writes the strength session and its sets in a single transaction. The client reuses one ID when retrying a save. Runs and the other activities use the same retry approach. [The first migration](lib/db/migrations/0001_active_workouts.sql) adds optional names, precise durations, retry identifiers and lookup indexes. Existing minute-only records remain readable.

### Workout checks

- In Chrome, started a nine-set template, copied a previous bench set, changed it to 155 lb × 8 and checked just that set. Pausing, reloading and returning through the dashboard preserved the entries. Review warned that eight sets would be skipped.
- Simulated a lost response after the database committed, then retried. History showed one workout with one set and 1,240 lb of volume. A custom movement saved at 212.5 lb × 5 could be repeated with those numbers and fresh checkboxes.
- Tested all seven quick starts, required run distance, an interrupted running timer, cross-tab draft updates, an unreadable draft and discard confirmation. Checked the launcher, template and sticky timer at seven widths from 320 to 1440 px.
- Applied the workout migration twice to a temporary database created from the baseline schema. A 675 lb lift, a 1,350-second run and a 35-minute ride kept their original values.

## December 15, 2026 · Profile and dashboard settings

The sidebar and mobile header now give access to **Settings** and **Profile**. The profile stores an optional name used for the dashboard greeting and initials. **At a glance** supports any nonempty combination of running, lifting, cycling, swimming, elliptical, StairMaster and sauna. Running and lifting remain the defaults.

The summary and charts share the same selection. The five time-based charts use one request for 26 weeks of activity, convert legacy minutes as needed and exclude future days. Total workout count and recent history remain visible across all sports. Dashboard changes update only the selection. Profile favorites can be copied into Settings without creating a permanent link between the two lists.

### Verification

| Check | Result |
| --- | --- |
| Browser and API | Saved cycling alone, reloaded, canceled a change, edited a sample profile, applied swimming and cycling favorites, selected all seven categories and restored defaults. A simulated failed settings save retained the previous selection and allowed a retry. |
| Profile upgrade | Applied [the profile migration](lib/db/migrations/0002_profile_settings.sql) twice in temporary databases. Original goals and favorites stayed intact. |
| Automated tests | All 19 frontend tests passed in America/Chicago, UTC and Pacific/Auckland. The eight API checks passed against an isolated PostgreSQL database, including simultaneous save retries, rollback, exercise history and independent profile edits. |
| Build | Type checks and production builds passed. Vite still reports the existing tooltip source-map warning and large frontend bundle. |

The browser checks used synthetic data and simulated viewport widths. Physical phone lock and recovery, GPS recording and cross-device draft synchronization remain unverified or unavailable. This is still a single-athlete prototype. The next milestone is to separate scheduled sessions from completed training.

## December 15, 2026 · Settings page and appearance

[Settings](artifacts/training-log/src/pages/settings.tsx) now has four directly accessible sections. The sidebar and mobile gear open Settings. **Customize** on the dashboard still opens the chart picker in place. Both versions use the same controls and save to the same profile field.

- **Appearance** offers Dark, Light and System. Each browser remembers its choice. Dark remains the default. Light mode uses stronger foreground colors for charts, labels, activity chips and calendar entries.
- **Notifications** stores three independent choices for future mobile alerts. [Migration 0003](lib/db/migrations/0003_notification_preferences.sql) starts them all off. No push service, device permissions or scheduled sends were added.
- **Connected apps** now owns the Strava controls and authorization feedback. The API callback path stays the same. It checks the authorization state before exchanging a code. Run imports ignore generic workouts, rides and swims. Profile retains the athlete’s identity and training preferences.

### Verification

The production build and all 19 frontend and 10 API checks passed. The API suite used a disposable PostgreSQL database. It checked independent notification updates and simulated a Strava connection, import, repeat import and disconnect. The sample feed contained a run, trail run, virtual run, generic workout, bike ride and swim. Exactly the three runs were added. A second import added none. The saved runs survived disconnecting.

Browser checks covered all four sections at six widths from 320 to 1440 pixels, changes through both dashboard controls, failed saves and retries, theme changes after a reload, live system appearance changes, and returning to an active ride after switching themes. The notification preferences survived reloads without changing dashboard or training choices. The local preview has no live Strava credentials. No external authorization, real activity import or mobile delivery was tested. The existing Vite bundle-size and tooltip source-map warnings remain.

## December 15, 2026 · One activity log and shared history

[Log Activity](artifacts/training-log/src/pages/activities-new.tsx) replaces the two manual logging buttons. All seven Quick start activities are available. The strength form keeps templates and set entry and adds an optional name and duration. Runs keep run type, heart rate, elevation, treadmill settings and pace. Other timed entries now accept seconds as well as minutes. Manual entries and the active timer remain separate.

**Workout → History** replaces the Runs and Lifts screens. It combines the three existing sources, sorts by workout date and creation time, and supports activity filters, text search, expandable details, confirmed deletion and repeat previews. The dashboard, calendar and saved workouts open the corresponding entries. Old run and lift bookmarks redirect to the matching history filter or manual form. No records were moved and no new database migration is required.

**Progress → Trends** and **PRs** use the same activity dropdown. Plans has its own tab. For cross-training, weekly summaries and records use exact elapsed seconds where available and fall back to legacy minutes. Missing distances stay unknown. Swim pace shows time per 100 yards. Sauna reports attendance without a longest-exposure record. Strength records fit the phone layout with a date and a link to the saved session.

### Verification

- The production build and type checks passed. All 26 frontend tests passed in America/Chicago, UTC and Pacific/Auckland. All 10 API checks passed with an isolated PostgreSQL database. The existing Vite source-map and bundle-size warnings remain.
- In a separate test database, logged all seven activity types in Chrome. Checked strength volume and duration, template entry without a duration, treadmill incline, exact time, history search, filters, repeat previews and deletion. A timed ride kept its distance when browsing history and returning to the timer.
- A new cycling distance record updated both Progress and PRs. Deleting the test entry removed the record. Checked the seven dropdown choices, independent Plans tab, old bookmarks and layouts from 320 to 1440 pixels. These checks used simulated browser widths. Physical devices remain untested.

Manual entries still need to be submitted before leaving the page. The next history improvement is editing saved sessions and exporting the combined log.

## December 16, 2026 · Seven-day dashboard, custom plans and imports

**At a glance** shows one activity at a time. Swipes, arrow buttons, keyboard controls and dots move between selected sports. Both the charts and summary cards use the last seven local dates ending today. Each bar represents one day of logged training. Long-term charts and plan estimates stay in Progress. Sauna is still available for logging and trends and has been removed from PRs.

**Custom plans** now begin with the goal, dates and a complete outline. The builder calculates duration from the dates and accepts optional estimates for later phases. Detailed sessions can be entered one day, one to four weeks or one calendar month ahead. The calendar marks planned sessions separately from actual training. [Migration 0004](lib/db/migrations/0004_plan_programming.sql) adds an empty schedule to existing plans. Plan and outline edits save together, with checks for overlapping phases, stale edits and changes outside the selected date window.

**Scan plan** reads text, PDFs and images on the device. It previews recognizable dates, activities, times and durations, lets the athlete correct them and highlights potential mismatches with profile preferences. The checks use rules. No documents are used for model training.

**Connected apps** adds Garmin Personal API access, COROS authorization and local FIT, TCX and GPX imports. Account previews are requested by the athlete and cover up to ten recent activities over seven days. The review screens identify previous imports and flag possible matches. Connections expire in memory. Background sync and multi-user accounts remain future work.

### Verification

- The frozen dependency install, workspace type checks and production build passed. The existing Vite source map and bundle size warnings remain. All 44 client tests passed in America/Chicago, UTC and Pacific/Auckland. All 28 API checks passed, including the isolated PostgreSQL suite and simulated provider requests.
- Chrome checks at mobile and desktop widths covered the seven daily values, filtered requests, single and multiple chart choices, drag, wraparound, arrow keys and the independent long-term Progress view. Sauna was absent from the PR options.
- Built a two-phase plan, scheduled two sessions, changed one from the calendar and confirmed the other survived a narrower window. The API rejected a session beyond the month boundary and preserved the saved outline after a rejected edit. The existing local plan survived migration.
- A sample PDF and a printed English image each produced two editable sessions in Chrome without sending the source to a service. A separate pasted plan kept later dates outside the first month. Tested a TCX import and duplicate detection across both file pickers using a separate database.
- Provider access, refresh, cancellation, disconnection and error behavior were exercised using fixtures. Real Garmin and COROS sign-in, device-specific files and physical touchscreens still need validation.

## December 16, 2026 · Scheduled workouts and results

**Calendar** and **Progress → Plans** now share a session card. On the scheduled day or later, start a timed workout, log an activity manually, attach a saved workout of the same sport within two days, or skip with an optional reason. A strength session can use a template. The browser draft keeps the plan and session IDs through a reload.

A check mark pairs the target with the actual result. A skipped session is struck through. Undoing a skip or unlinking a workout restores the plan without changing History. If saving succeeds but linking fails, a message directs the athlete to the existing workout to avoid entering it twice.

[Migration 0005](lib/db/migrations/0005_plan_session_links.sql) stores each result separately from the schedule. Unique indexes prevent a second session from claiming the same workout. The API reads current metrics from the workout. Deleting a workout clears its link, and a plan edit removes obsolete links in the same transaction. Fresh database setup also installs the deletion trigger.

### Verification

- The frozen install, workspace type checks and production build passed. Vite still reported the tooltip source map and large bundle warnings.
- All 51 frontend tests passed in America/Chicago, UTC and Pacific/Auckland. New cases cover sport and date matching, exact durations, attaching a strength template and restoring a draft with its plan IDs.
- All 31 API checks passed. A disposable PostgreSQL database exercised the fresh schema push and two applications of migration 0005 over a populated 0004 schema. The original plan and workout counts were preserved.
- A scheduled 45-minute ride linked to a 38-minute result kept one ride and 2,280 seconds in the activity data for Dashboard and Progress. Calendar totals stayed at 38 minutes. The API also rejected conflicting links, stale edits and changes outside the programming window. Unlinking, skipping, removing a session and deleting a workout all preserved the expected history.

## December 16, 2026 · Editing saved workouts

All seven sports now have **Edit** in Workout history, on completed Calendar entries and beside recent dashboard activities. The strength detail page offers the same editor. The manual forms load saved fields, including exact seconds, run incline, heart rate, exercise notes and effort for each set. Strength workouts support adding, removing and moving exercises and sets. Saving refreshes history, totals, charts and records. Unsaved edits prompt before leaving.

The API accepts timed activity updates and full strength replacements. All three edit paths compare the loaded revision under a row lock. A stale save returns HTTP 409 and the editor offers **Reload session**. A full strength replacement commits the session, exercises and sets together. Individual exercise and set changes also advance the session revision. All three tables already have `updated_at`, so no migration was needed.

Imported workouts retain Strava IDs, retry IDs and the original device start marker. File and account previews check the full log for those keys because a workout can move to a different date. Changes stay local to the training log. Timed activities can switch between Bike, Swim, Elliptical, StairMaster and Sauna. Switching between those activities, a run and a strength workout requires deleting and logging again.

### Verification

- Regenerated the API client and validators. The frozen install, workspace type checks and production build passed. The existing Vite tooltip source map and bundle size warnings remain.
- All 51 client tests passed in each of America/Chicago, UTC and Pacific/Auckland. Coverage includes duration rounding, minute-only records, zero elevation, set ordering, optional fields, device import matching and unsaved Back navigation.
- All 32 API tests passed using a disposable PostgreSQL database and simulated provider responses. Tests covered every timed sport, concurrent run saves, stale edits, changes through individual set routes, rollback after a forced database failure and a repeated Strava import after an edit. The cycling test compared records and weekly totals computed from the API list responses, plus the Calendar response, before and after changing distance and time.
- In Chrome at 390 × 844, edited a treadmill run from the dashboard and a ride from Calendar, triggered a stale save and reloaded the newer notes. Reordered sets and exercises from History and verified the weight and effort after saving. The first browser Back check exposed an early route change. After registering the guard before the router, declining Back twice, Cancel and an app link each kept the edited weight visible. Confirming discard left the saved workout unchanged, and an untouched form closed without a prompt.

Combined export and real provider testing remain open.

## December 16, 2026 · Athlete accounts and private training logs

**Sign-in** protects workouts, plans, profiles, exports and connected services. After sign-in, the athlete returns to the screen they requested. Settings shows the current email and a sign-out button. Expired sessions can resume a draft after the same athlete signs back in. Explicit sign-out or a change of athlete clears the draft and cached training data.

**Existing logs** move to one owner with [migration 0007](lib/db/migrations/0007_accounts.sql). The owner claims the log with a private setup code and the configured email, if supplied. A clean installation uses ordinary signup. The Replit post-merge hook leaves database upgrades to the explicit migration steps.

### Security choices

- Argon2id password hashes use 64 MiB of memory and three iterations. Login rotates the 256-bit random session token. PostgreSQL stores its SHA-256 digest and a 30-day expiry. The cookie is HttpOnly, SameSite=Lax and Secure in production. The API checks request origins on writes and disables response caching.
- Login and signup share limits by IP and normalized email. Proxy trust is opt-in. Password recovery can use the session revocation helper when email verification is available.
- Ownership checks include child rows, raw aggregates, previous sets, CSVs and import identifiers. Foreign IDs return 404. OAuth state is tied to the initiating account and session. Device grants require a matching browser and athlete. A stale browser tab cannot submit another athlete’s edits after an account switch.

### Verification

- The frozen install and workspace build passed. All 46 client checks passed in America/Chicago, UTC and Pacific/Auckland. All 41 API checks passed against isolated PostgreSQL 16 and simulated provider responses. No OpenAPI definitions changed.
- Tested the existing-data upgrade twice, claim protection, token rotation, expiry, logout, request origins, throttling, signed-out route coverage, cross-account reads and writes, reports, exports and import ownership.
- Chrome checks at mobile and desktop widths covered signup, secure cookie attributes, two independent histories, recovery after expiry, clearing a workout on sign-out, restoring a filtered route and rejecting an external return address. Real provider logins and outbound email were outside these tests.

## December 16, 2026 · Day-first scheduling and weekly volume targets

**Goal → Phases & volume → Schedule** lets athletes pick any of seven sports and enter optional estimates for the entire plan. Quick fill ramps from a starting value to a peak, with 60% of the peak in a Taper phase. The four-phase shortcut is available from four weeks onward. Each phase can use different units. Speed work remains a separate optional count.

**Schedule** opens on the first available date. The Monday–Sunday grid selects a day without adding a workout or moving the page. Add multiple sessions to the same day, move them to other dates and correct errors at the highlighted field. Saved sessions due today or earlier retain the start, logging, linking and skip actions. Completed and skipped sessions are read-only in this editor.

**Trends** shows logged workouts against the latest active plan for each sport. A dashed target line can extend up to 12 weeks ahead. Charts use the plan week covering most of each Monday–Sunday interval, even across daylight saving changes. Each unit has its own series. Lifting tonnage stays separate from session targets.

**Integration** combines scheduled workout links, saved workout editing and accounts. A linked workout’s edited numbers update the displayed result. Unlink it before changing sports. Authentication and ownership checks apply to the new editing and scheduling routes. The upgrade order is [0005 for links](lib/db/migrations/0005_plan_session_links.sql), [0006 for volume](lib/db/migrations/0006_plan_volume_targets.sql) and [0007 for accounts](lib/db/migrations/0007_accounts.sql). The two original drafts both proposed number 0005. The account migration moved to 0007 after links reached main. See the [upgrade steps](README.md#upgrading-an-existing-log) before opening an existing log.

### Verification

- `pnpm install --frozen-lockfile` and `pnpm run build` passed on Node 24 and pnpm 10.33.0. Vite still reports source map and chunk size warnings.
- `TZ=America/Chicago pnpm test`, `TZ=UTC pnpm test` and `TZ=Pacific/Auckland pnpm test` each passed all 77 tests.
- `UFT_TEST_POSTGRES_URL=postgresql://127.0.0.1:5432/template1 node --test artifacts/api-server/test/*.test.mjs` passed all 53 checks with no skips. Tests cover access across two accounts, linked metrics, rollback, import identity, protected windows, revision conflicts and migration replays.
- Rehearsed upgrades separately from the original 0004 schema on a disposable PostgreSQL 16 database. Reapplication preserved a 38-minute workout link, 25.3 miles and three strength sessions per week, and one owner for the original log.
- Chrome at 375 and 1280 pixels covered creating a plan with Power focus, filling Run and Bike estimates, selecting days without scrolling or adding entries, adding three sessions on a day, moving one and saving two. Verified phase edits, inline errors, reopening, dashed target lines, current-week markers and toggling future weeks. Tooltips showed 12 of 15 miles and 38 of 55 minutes.
- Further signed-in Chrome checks covered scanning pasted plan text, preserving newer edits on a stale save, linked timer recovery after reload, read-only results, linked workout edits, reorderable strength sets and canceling Back navigation. Tests used synthetic training data and simulated providers. Physical phones, live provider authorization and a production rollout remain untested.

## December 18, 2026 · Today on the dashboard and phone access

The dashboard opens with today's sessions across plans, ordered by time. Start a timer, resume an active workout, log a result, link an existing workout or skip. The last schedule save now records its date inside the plan's existing programming data. This distinguishes rest from a day that still needs scheduling. Older plans use the last plan revision until their schedule is saved. A quick note or phase change keeps the window in place. No database migration or OpenAPI update is needed.

**Done today** shares the three seven-day queries with the charts and summary. It appears after the first workout and shows actual time, optional distance and lifting volume. A planned tag identifies a same-day link. The section updates when a session changes and clears at local midnight.

[Open on your phone](README.md#open-on-your-phone) explains the opt-in Wi-Fi preview and optional private HTTPS setup. Only the development web server listens on the network. The API stays on loopback. The phone layout allows pinch zoom, clears the safe areas and includes standalone home-screen icons. Workout IDs and file import duplicate checks also work on local HTTP.

[Planned session](docs/screenshots/today/planned.png) · [Rest day](docs/screenshots/today/rest.png) · [After logging](docs/screenshots/today/logged.png) · 390×844, sample account

### Verification

- The frozen install and workspace build passed with Node 24 and pnpm 10.33.0. Vite still reports the existing tooltip source map and bundle size warnings.
- All 87 client tests passed separately in America/Chicago, UTC and Pacific/Auckland. Import IDs matched Web Crypto for 101 sample records on the HTTP fallback.
- All 58 API checks passed with zero skips using PostgreSQL 16 and simulated provider responses. The checks cover private address ranges, ports, the opt-in flag, production restrictions and preservation of the schedule date.
- Regular development bound both servers to loopback. Phone mode printed the Network URL and same-Wi-Fi hint. [Playwright](scripts/check-today.cjs) used that HTTP address with disposable accounts in Chrome at 375×812 and 390×844. Sign-in, rest, skip and undo, starting and resuming, logging, editing, Calendar day details and all three builder steps passed. Saving a second plan updated the dashboard. Measured page widths, 44 px touch heights and 16 px form text.
- Confirmed no reload between saving and editing a ride. Additional checks covered dismissing the empty prompt, retrying a failed plans request, linking an existing workout and rolling over midnight in an open tab. A run, lift and ride totaled 1 h 25 min, 4.2 mi and 700 lbs.
- Next check on a physical phone over trusted Wi-Fi, including the firewall prompt and home-screen launch. The tests used browser emulation. Tailscale and live provider sign-ins remain untested.

## December 19, 2026 · Private phone access and installation

[Use it anywhere with Tailscale](README.md#use-it-anywhere-with-tailscale-recommended) covers setup, the Desktop launcher and the same-Wi-Fi fallback. `pnpm dev:tailscale` discovers the Mac’s private address, accepts that exact origin, and connects Vite live updates over HTTPS. Both servers stay on loopback. The script checks Serve before startup and before shutdown to preserve existing routes. The Desktop launcher lives outside Git.

The web app now has a portrait manifest, an opaque Apple touch icon and a maskable icon. Production builds stamp a new worker version and use the deployment path for the app ID and worker scope. An offline reload checks the device for a valid draft before mentioning a saved workout. It never opens the athlete’s log without checking the session. **Update available** lets the athlete choose when to reload. Development keeps live updates and skips worker registration.

### Verification

- The frozen install and workspace build passed with Node 24 and pnpm 10.33.0. The existing tooltip source map and bundle size warnings remain. All 93 app and launcher tests and all 58 API checks passed, including the unchanged origin tests with PostgreSQL 16.
- On the Mac, confirmed the connected iPhone uses the same Tailscale account. Verified the HTTPS certificate, private Serve route, default and custom web ports, Ctrl+C, SIGTERM and preservation of a manually configured route. Simulated a missing CLI and an HTTPS setup prompt. Both stopped with instructions.
- [Mobile browser checks](scripts/check-today.cjs) passed through the live private address at 375×812 and 390×844 using a disposable database. Covered sign-in, starting and resuming a workout, logging a ride and editing it. A file edit reached the open page over secure WebSocket on port 443 without navigation. Local and same-Wi-Fi modes kept their normal WebSockets. None registered a worker.
- [Chrome installation check](docs/screenshots/uft-installability.png) returned zero installability errors. The manifest and three icon sizes passed. The two advisories concern optional screenshots for richer install prompts. A second preview at `/uft/` passed installation, icon, worker scope and offline checks. In standalone emulation at 390×844, controls cleared the simulated status bar in light and dark themes.
- In production preview with a test account, 15 API responses bypassed the worker. Only public HTML and hashed CSS and JavaScript appeared in the cache. Tested offline with and without a saved draft, after sign-out and after cache removal. Rebuilding left the timer running. Choosing **Reload** replaced the old cache and restored the timer and notes.
- Physical iPhone checks remain for cellular access, sign-in, logging, editing, live updates and the UFT Home Screen launch. Custom iOS launch images were skipped. No hosted deployment was made.

## December 19, 2026 · Calendar competitions and session scheduling

The calendar now uses one list for its legend and event colors. Regular runs are blue, including Long Run and Other. Event titles and day details keep the run type. Lifts are orange and StairMaster is yellow. A trophy and red color identify a competition in any sport. Planned competitions have a dashed outline until completed or skipped.

[Migration 0008](lib/db/migrations/0008_competition_flag.sql) adds `competition` to lifts and timed activities. Existing entries default to false. A logged run uses its existing Race type. Strava runs with `workout_type` 1 import as Race. Other trail runs still import as Trail. The calendar endpoint is now in the generated API contract.

The plan editor accepts optional run type, treadmill, incline, distance and competition settings. Treadmill is independent of run type so a Tempo run can also have an incline. Start a planned workout to carry over those choices and see the target. Actual distance stays empty until entered. Duplicate focuses the copy’s date and preserves the original result. Sessions outside the editing window can be copied to the selected day.

### Verification

- Frozen install, API client regeneration and the workspace build passed. The existing tooltip source map and bundle size warnings remain. All 107 app tests passed in America/Chicago, UTC and Pacific/Auckland. All 62 PostgreSQL API checks passed with no skips, including ownership, omitted PATCH fields, full lift replacement and calendar reads.
- Applied 0008 to a populated test database. All earlier lifts and activities had false flags and matched their original rows in every other field. Verified that existing plan JSON round trips without any new fields.
- WebKit and Chrome at 375 and 390 px showed two legend rows in both themes. Logged and edited a competition lift and bike ride through the calendar. Verified trophies, day chips and restored sport colors. Date, time and other fields fit in the plan details, schedule, run, lift and activity forms. The grid has one track on phones, two from 640 px and four from 768 px. Controls span pairs of tracks while the expanded tablet sidebar limits available space.
- Verified a 5 mi, 45 min Tempo treadmill run at 2% in Today, Calendar and the running timer. The distance field started empty. Logging 5.2 mi in 44:10 showed both target and actual. A planned 20 mi bike competition changed to normal completed styling after linking. A planned run competition started as Race.
- Copied planned, completed and skipped sessions, changed the copy’s date and copied from outside the programming window. Original results stayed linked. The existing mobile dashboard checks passed at both phone sizes.
- These screenshots use synthetic workouts. Browser tests used desktop engines with phone viewports. The native date and time controls accepted input. Physical iPhone pickers and live Strava import remain unverified.

| WebKit at 390 px | Before | After |
| --- | --- | --- |
| Calendar legend | ![Original calendar](docs/screenshots/calendar/legend-before-390.png) | ![Two-row calendar legend](docs/screenshots/calendar/legend-after-390.png) |
| Session editor | ![Original session editor](docs/screenshots/calendar/editor-before-390.png) | ![Single-column session editor](docs/screenshots/calendar/editor-after-390.png) |

Also checked at 375 px · [Calendar](docs/screenshots/calendar/legend-after-375.png) · [Session editor](docs/screenshots/calendar/editor-after-375.png)

## December 20, 2026 · Copy a training week and compare scheduled volume

**Copy week** repeats the selected Monday–Sunday week on the same weekdays for up to four weeks. The preview adds up the sessions and miles that fit and explains any omissions. Athletes can also repeat the previous week from **Copy from outside this window**. Copies get new IDs and keep their training details. The plan stays a draft until saved.

**Replace planned sessions** preserves linked, completed, skipped and out-of-window sessions. A builder save also checks for a new link or skip under the plan lock. If another client recorded a result during the edit, the athlete can restore the saved session and keep the rest of the draft.

**Progress → Trends** adds the remaining schedule to this week's logged volume. Only planned sessions for that sport dated today or later count. The running chart uses a dotted projection with hollow points. Other sports stack striped scheduled bars over completed work. A week with missing distances or durations shows how many sessions lack that measure. Future weeks use the schedule alone. Strength tonnage and dashboard totals are unchanged.

### Verification

- The frozen install and workspace build passed on Node 24. Existing tooltip source map and bundle size warnings remain. All 118 tests passed in each of America/Chicago, UTC and Pacific/Auckland. All 62 isolated PostgreSQL API checks passed with no skips.
- Built a week with a 5 mi Tempo treadmill run at 2%, a 10 mi Long Run, a lift and an 18 mi bike competition. Copied it three weeks ahead, saved and reopened 16 distinct sessions with their original settings. Checked the one-week limit, a four-week copy, a previous week with read-only days, and a partial copy ending at the plan target.
- Copied a completed session into a fresh planned one. Replacing a week kept its logged workout and skipped session. Simulated a second client skipping a session before the first saved, then restored its result and saved the rest.
- Logged and linked 12 mi from Today. The chart showed 15 mi remaining, 27 mi projected and 90% of a 30 mi goal. Next week showed 28 mi and 93%. Verified a missing distance after editing the plan and the current point with lookahead off. Checked cycling at 30 min done plus 60 min scheduled, strength sessions separately from tonnage and swimming without a target.
- Used synthetic accounts in a separate database. Checked 390 px touch layouts in WebKit and Chrome across dark and light themes, plus desktop mouse interaction. Tapping a point showed the selected week and tapping it again dismissed the details. No physical phone was used.

| Copy week | Scheduled mileage |
| --- | --- |
| ![Preview of three new weeks](docs/screenshots/weeks/copy-week.png) | ![Projected mileage compared with a 30-mile goal](docs/screenshots/weeks/scheduled-mileage.png) |

[Weekly breakdown](docs/screenshots/weeks/week-details.png) · [Light theme](docs/screenshots/weeks/scheduled-mileage-light.png)

## December 23, 2026 · Live weekly totals and graphite themes

Select a day in **Schedule** to compare the week’s planned miles, minutes or sessions with each sport’s target. Changes to the draft update the summary and the primary sport’s grid total immediately. Select a missing value to visit its day. **Copy week** shows each destination before and after adding or replacing sessions.

The builder counts the plan on paper. It includes completed work at planned values and all read-only days in the week, and excludes skipped sessions. Progress uses logged values for **Done** and only unfinished sessions from today onward for **Scheduled**. Both use the same weekly totals and Thursday-based phase lookup.

Dark mode now uses graphite surfaces. The light palette and calendar category colors are proposals for Keagan to review. The two themes share blue actions, green completion states and gold or silver achievements. Local IBM Plex fonts, a white pulse mark on graphite and a new cache version ship with the production build. Strava retains its brand orange.

### Verification

- Frozen install, type checks and production builds passed on Node 24. All 126 tests passed in each of America/Chicago, UTC and Pacific/Auckland. All 62 PostgreSQL API tests passed without skips. Vite still reports the existing tooltip source map and bundle size warnings.
- Tested a Wednesday start and a 30 mi target in Chrome at 390 and 1280 px in both themes, plus WebKit at 390 px in both themes. Adding 5 and 10 mi showed 15 mi. Editing the second run to 12 showed 17 mi. Checked over-target, deletion, duplication, a missing distance, a 20 mi ride without a target, and changing the target to 32, clearing it and restoring 30. The 14 day buttons stayed at least 44 px high. No plan requests occurred during draft edits.
- Copied the three sessions to the following week. The preview, grid, summary and saved Progress tooltip agreed on 15 / 30 mi of running. In a separate test a 5 mi plan linked to a 9 mi result plus 7 mi still scheduled and 20 mi skipped showed 12 mi in the builder and 16 mi projected in Progress. A missing distance opened the read-only day before and after reopening the plan.
- Checked Dashboard, Calendar, Progress, Workout, History, PRs, Plans, Settings, Appearance and sign-in in both themes at both widths. Axe reported no contrast violations. A second check of computed text and background colors covered SVG labels and overlapping elements that axe could not resolve. No Google font requests occurred.
- Installed and launched the production build in standalone mode in a temporary Chrome profile. Verified the manifest, theme metadata and maskable icon safe zone. With the network and browser HTTP cache disabled, the service worker served all seven Plex weights and five icons. The iPhone home screen, splash and status bar still need a physical device check.

### Weekly summary at 390 px

<img src="docs/screenshots/graphite/weekly-summary-390.png" width="390" alt="This week shows 15 out of 30 run miles, 50 percent, and a 20 mile ride with no target">

### Before and after

These captures use synthetic workouts from a separate database.

| Screen | Before | After |
| --- | --- | --- |
| Dashboard · dark | ![Dashboard in dark mode before the update](docs/screenshots/graphite/before-dashboard-dark.png) | ![Dashboard in dark mode after the update](docs/screenshots/graphite/after-dashboard-dark.png) |
| Dashboard · light | ![Dashboard in light mode before the update](docs/screenshots/graphite/before-dashboard-light.png) | ![Dashboard in light mode after the update](docs/screenshots/graphite/after-dashboard-light.png) |
| Calendar · dark | ![Calendar in dark mode before the update](docs/screenshots/graphite/before-calendar-dark.png) | ![Calendar in dark mode after the update](docs/screenshots/graphite/after-calendar-dark.png) |
| Calendar · light | ![Calendar in light mode before the update](docs/screenshots/graphite/before-calendar-light.png) | ![Calendar in light mode after the update](docs/screenshots/graphite/after-calendar-light.png) |
| Progress · dark | ![Progress in dark mode before the update](docs/screenshots/graphite/before-progress-dark.png) | ![Progress in dark mode after the update](docs/screenshots/graphite/after-progress-dark.png) |
| Progress · light | ![Progress in light mode before the update](docs/screenshots/graphite/before-progress-light.png) | ![Progress in light mode after the update](docs/screenshots/graphite/after-progress-light.png) |

## December 23, 2026 · Track lanes icon

Replaced the pulse icon with the supplied Track lanes SVG and four PNGs. Verified the rounded corners, opaque Apple and Android edges, Android safe zone, and readability at 16 and 32 px. The production build and all 126 tests passed. Chrome DevTools reported no manifest or installability errors, and the built icons matched the source files.

## December 23, 2026 · Sports logging

Sports is one activity immediately before Sauna. The shared picker offers 15 named sports and Other, with optional Practice or Game. Only **Race / competition** changes a magenta Sports entry to a red trophy. The log remembers the previous sport. Repeat and scheduled starts carry the sport details into a fresh workout.

Plans use sessions or minutes. Optional logged distance stays out of running totals. Progress groups sessions and time by sport, including matching custom names regardless of case. Sports can be a dashboard chart or profile favorite and has no PR category. Garmin and COROS previews let the athlete resolve ambiguous sports before import.

Apply [0009](lib/db/migrations/0009_sports_activities.sql) before starting the new version. See the [upgrade steps](README.md#upgrading-an-existing-log).

### Verification

- Frozen install, type checks and production build passed. All 141 tests passed in America/Chicago, UTC and Pacific/Auckland. All 66 isolated PostgreSQL API tests passed, including applying 0009 twice to an existing log, account isolation, editing linked workouts and saving eight charts.
- Used synthetic data at 390 and 1280 px in Chrome, plus 390 px WebKit, in both themes. Logged a 90-minute Soccer game, toggled the competition trophy and checked Spikeball in History, Calendar and Progress. Verified the last-sport default, repeat, timer recovery, the required sport in Finish, and changing between Sports and Bike.
- Planned Soccer practice against a two-session weekly target. Checked the builder and Progress totals, manual log prefill, a timed start from Today, and completion. Linked basketball to planned soccer and edited the linked game to rugby. The activity category stayed locked until unlinking.
- Tested device mappings and import review with fixtures, including FIT parent and sub-sport pairs and mocked COROS responses. No live device account was used.

| 390 px | Dark | Light |
| --- | --- | --- |
| Log Activity | ![Log a game in dark mode](docs/screenshots/sports/log-dark.png) | ![Log a game in light mode](docs/screenshots/sports/log-light.png) |
| Calendar | ![Dark calendar and legend](docs/screenshots/sports/calendar-dark.png) | ![Light calendar and legend](docs/screenshots/sports/calendar-light.png) |
| Quick start | ![Dark quick start](docs/screenshots/sports/quick-dark.png) | ![Light quick start](docs/screenshots/sports/quick-light.png) |

## December 23, 2026 · Save one day at a time

**Add session** now sits below the day's sessions and focuses the new name field. **Save day** saves the whole plan, including goals, targets and copied weeks. The first save creates the plan and updates its address. The builder stays open and selects the next empty day in the window. If none remains, the current day stays selected.

**Finish Scheduling** saves outstanding edits and returns to Plans. Leaving early prompts only when there are unsaved changes. Previously saved days stay in the plan. Progress now labels this week's work **Completed** and **Remaining** in the chart popup and the summary below it.

### Verification

- Frozen install, type checks and production build passed. All 147 tests passed in America/Chicago, UTC and Pacific/Auckland. All 66 isolated PostgreSQL API tests passed. No API or database change was needed.
- Ran `scripts/check-today.cjs` against a disposable database at 390×844 and 375×812. Confirmed today's workout actions, next-day focus, dashboard rollover and one saved plan after finishing.
- Used synthetic accounts in Chrome at 390 and 1280 px and WebKit at 390 px, in dark and light mode. Checked first save and refresh, repeat saves, double taps, three sessions on a day, skipped dates, the end of the window, cross-day validation, Copy week, narrower windows, offline retry and finishing with edits on two days.
- Checked unsaved changes through the close button, Cancel, links, Back, Trends, refresh and tab close. A clean plan closed without a prompt. Confirmed conflict handling, ended plans, pre-built plans, and the weekly chart on hover and tap.

![390 px view of the next empty day after saving a five-mile run](docs/screenshots/save-day-390.png)

## December 23, 2026 · Distance, time and StairMaster readings

**At a glance** combines time with distance for runs, rides, swims and elliptical sessions. Tap a total to switch the daily bars. The chart reports how many sessions contributed each optional reading. A session with no distance still counts toward time and workouts.

StairMaster logs accept floors and steps independently, including in the timer and Finish dialog. Repeat shows the previous readings and starts empty. History, Calendar, Progress and PRs now show the readings you logged. The existing mileage field remains available.

Apply [0010](lib/db/migrations/0010_stair_climbing.sql) before running this version. See the [upgrade steps](README.md#upgrading-an-existing-log).

### Verification

- Regenerated the API clients from OpenAPI. Frozen install, type checks and production build passed. All 158 tests passed in America/Chicago, UTC and Pacific/Auckland. All 70 isolated PostgreSQL tests passed, including applying 0010 twice to existing activities, validating limits and checking account isolation.
- Tested synthetic logs in Chrome at 390 and 1280 px in both themes and in mobile WebKit. Checked all eight activities, a 124.65-mile week lasting 11:42:08, rides with incomplete mileage, swimming without distance, tooltips, swiping and keyboard navigation.
- Logged 64 floors in 25 minutes, edited the workout to add 1,024 steps and checked the dashboard, History, Calendar, totals and records. Verified timed entry, Finish, older drafts, repeat and clearing both fields when switching to Bike.

| 390 px | Dark | Light |
| --- | --- | --- |
| Summary | ![Dark summary](docs/screenshots/glance/summary-dark.png) | ![Light summary](docs/screenshots/glance/summary-light.png) |
| Cycling distance | ![Dark cycling miles](docs/screenshots/glance/cycling-distance-dark.png) | ![Light cycling miles](docs/screenshots/glance/cycling-distance-light.png) |
| Cycling time | ![Dark cycling time](docs/screenshots/glance/cycling-time-dark.png) | ![Light cycling time](docs/screenshots/glance/cycling-time-light.png) |
| StairMaster | ![Dark floors and steps](docs/screenshots/glance/stairmaster-dark.png) | ![Light floors and steps](docs/screenshots/glance/stairmaster-light.png) |

## December 23, 2026 · Cross-training and planned rest days

Rowing, Skiing, Hike/Ruck, Conditioning and Mobility bring the log to 13 activities. **Quick start** puts seven favorites and defaults within reach, with the remaining choices under **More**. The Calendar legend follows the visible month. Optional types such as Ruck and Yoga carry through scheduling, timed and manual logging, search, repeat and import review.

Apply [0011](lib/db/migrations/0011_cross_training.sql) before starting the new version. See the [upgrade steps](README.md#upgrading-an-existing-log). The API clears `activityDetail` when changing activities and keeps `carriedWeightLbs` only for Ruck. Rowing and SkiErg display meters and pace per 500 meters, storing miles to five decimal places. Skiing totals use miles, and SkiErg stays out of farthest and fastest skiing records.

In a separate commit, **Mark as rest day** adds a moon to an empty date. **Save day** skips these dates and **Copy week** carries them forward. Putting any session on a marked date clears the moon. The plan stores marks in `programming.restDays` without a database migration. Today checks each active plan, including marks outside a shortened scheduling window. Rest marks add no workouts to the Calendar or Progress.

### Verification

- Regenerated the clients from OpenAPI. The frozen install, type checks and production build passed. All 183 tests passed in each of America/Chicago, UTC and Pacific/Auckland. All 79 isolated PostgreSQL tests passed, including account separation, rest-only plans, legacy saves and applying 0011 twice with existing distances intact. The cross-training commit also built and passed its tests independently.
- Tested synthetic accounts in Chrome at 390 and 1280 px and WebKit at 390 px in both themes. Checked favorites, the compact legend, dashboard settings, Rowing distance and time, a 35 lb ruck changed to a hike, ski units, Yoga, a Hyrox competition and existing activity flows. A 2,000 m row in 8 minutes reopened as 2,000 m with a pace of two minutes per 500 m. Tested Garmin and COROS mappings with simulated data.
- Started planned Yoga from Today, finished it and checked the linked result and Mobility target. Saved consecutive rest days, reloaded the plan, verified the next open date, cleared a mark by adding a session, checked unsaved changes and copied a week. Added a regression test for rest days in a partial destination week. Verified the Rest day card on Today.

| 390 px | Dark | Light |
| --- | --- | --- |
| Rest day | ![Rest day in dark mode](docs/screenshots/cross-training/rest-day-dark.png) | ![Rest day in light mode](docs/screenshots/cross-training/rest-day-light.png) |
| Quick start | ![Quick start in dark mode](docs/screenshots/cross-training/quick-closed-dark.png) | ![Quick start in light mode](docs/screenshots/cross-training/quick-closed-light.png) |
| Quick start expanded | ![Quick start expanded in dark mode](docs/screenshots/cross-training/quick-open-dark.png) | ![Quick start expanded in light mode](docs/screenshots/cross-training/quick-open-light.png) |
| Calendar | ![Calendar in dark mode](docs/screenshots/cross-training/calendar-dark.png) | ![Calendar in light mode](docs/screenshots/cross-training/calendar-light.png) |
| Rowing | ![Rowing in dark mode](docs/screenshots/cross-training/rowing-dark.png) | ![Rowing in light mode](docs/screenshots/cross-training/rowing-light.png) |

## December 23, 2026 · Automatic Garmin and COROS imports

Watch connections now belong to an athlete account. The server encrypts credentials with AES-256-GCM, keeps an import receipt when a workout is deleted and releases the connection before revoking COROS access. Apply [0012](lib/db/migrations/0012_device_sync.sql) before launching. The [setup guide](README.md#import-from-garmin-or-coros) covers encryption keys and connecting for the first time.

New, recognizable workouts sync about every 15 minutes. Foreground checks and **Sync now** share a two-minute cooldown. Possible duplicates, unrecognized activities and runs missing distance go to **Needs review**. Only a unique non-strength workout and a single matching open session can link automatically. You can keep both entries or remove a duplicate watch copy with confirmation.

### Verification

- Frozen install, type checks and build passed. All 191 tests passed in each of America/Chicago, UTC and Pacific/Auckland. All 105 API tests passed, including an isolated PostgreSQL database with 0012 applied twice, account separation, independent API processes, lease races, credential checks and retry schedules.
- Used fake Garmin and COROS responses. Checked paging, token rotation, 96 polls with a limited FIT allowance, both duplicate orders, deletion, edits, plan links and disconnects. No live provider accounts were used.
- In Chrome at 390 and 1280 px in both themes, connected a fake watch, restarted the server, signed in again and checked a run appeared once and completed its planned session. Deleted it and synced again, reviewed a watch lift and unknown activity, checked a rejected key and verified disconnect left the saved workouts intact.

| 390 px | Dark | Light |
| --- | --- | --- |
| Connected | ![Connected in dark mode](docs/screenshots/device-sync/connected-dark.png) | ![Connected in light mode](docs/screenshots/device-sync/connected-light.png) |
| Reconnect | ![Reconnect in dark mode](docs/screenshots/device-sync/reconnect-dark.png) | ![Reconnect in light mode](docs/screenshots/device-sync/reconnect-light.png) |
| Needs review | ![Needs review in dark mode](docs/screenshots/device-sync/review-dark.png) | ![Needs review in light mode](docs/screenshots/device-sync/review-light.png) |
| Dashboard | ![Dashboard in dark mode](docs/screenshots/device-sync/dashboard-dark.png) | ![Dashboard in light mode](docs/screenshots/device-sync/dashboard-light.png) |

## December 23, 2026 · Schedule strength workouts from templates

Choosing Strength opens the workout picker. Search by template or exercise, create a workout without leaving the draft, or continue without one. Scheduled strength stores an optional `templateId` in the existing plan JSON. No migration is needed. New references are checked against the plan owner's templates.

Today, Calendar and Plans can expand a workout to show sets, reps and weights. Start workout and Log as done use the latest template, while started or saved workouts keep their sets. Renaming or deleting a template keeps the scheduled title and date. Deleting a template shows the number of upcoming days that use it.

### Verification

- Frozen install, type checks and production build passed. All 196 tests passed in America/Chicago, UTC and Pacific/Auckland. All 106 API tests passed, including rejected references from other accounts and deleted templates on copied and out-of-window sessions.
- Ran the Today browser check against disposable PostgreSQL data at 390 and 375 px. Checked the builder in Chrome at 390 and 1280 px and WebKit at 390 px in both themes. Verified template creation with another unsaved session, search, dismissal, name preservation, copying, refresh, switching to Run and the expandable exercise list.
- Checked editing and deleting templates across tabs, draft recovery after a rejected save, a short mobile viewport and discarding a partially completed template. Delaying the plan request reproduced a loading issue when the template list arrived first. Verified the corrected preview in Chrome and WebKit, including Retry and explicit empty starts after a failed request.

| 390 px | Dark | Light |
| --- | --- | --- |
| Workout picker | ![Workout picker in dark mode](docs/screenshots/schedule-templates/prompt-dark.png) | ![Workout picker in light mode](docs/screenshots/schedule-templates/prompt-light.png) |
| No templates | ![No templates in dark mode](docs/screenshots/schedule-templates/empty-dark.png) | ![No templates in light mode](docs/screenshots/schedule-templates/empty-light.png) |
| Scheduled day | ![Scheduled day in dark mode](docs/screenshots/schedule-templates/day-dark.png) | ![Scheduled day in light mode](docs/screenshots/schedule-templates/day-light.png) |
| Today | ![Today in dark mode](docs/screenshots/schedule-templates/today-dark.png) | ![Today in light mode](docs/screenshots/schedule-templates/today-light.png) |
| Start preview | ![Start preview in dark mode](docs/screenshots/schedule-templates/preview-dark.png) | ![Start preview in light mode](docs/screenshots/schedule-templates/preview-light.png) |

## December 23, 2026 · Set goals and log personal bests in PRs

PRs & Goals compares open targets across activities, shows pace and the remaining gap, and records the first date a qualifying effort reached the target. One shared matcher handles records, actual lift sets, bodyweight reps, full times and sport-specific distances. Runs more than 1% short no longer qualify, so an older PR may change. A hand-entered effort can set a record without adding a workout or changing training volume. Saved workouts, edits, imports and results check for reached goals.

Swims retain the chosen pool unit, including through edits, repeats and the timer. Imports keep five decimal places in miles. Older swims and drafts keep miles. Back up and apply `0013_goals.sql` before starting the updated app.

### Verification

- Ran a frozen install, production build, tests in Chicago, UTC and Auckland, and the isolated PostgreSQL suite. Covered migration replay, ownership, invalid measures, day boundaries, import matches, and the separation of results from training data.
- Tested with synthetic accounts in Chrome and WebKit in both themes at phone and desktop widths. A 21:30 run showed 1:30 remaining, 19:50 triggered the toast, and deleting the faster run reopened the goal. A 22-mile hand result appeared in Records.
- Checked a 205 × 5 set against a 225 lb goal, then a qualifying 225 × 1. Checked a 400 m swim in 6:20 against a 6:00 target, conversion to yards and the timer. Inspected long names, the empty Run list and a short viewport.

| 390 px | Dark | Light |
| --- | --- | --- |
| Goals | ![Goals in dark mode](docs/screenshots/goals/goals-dark.png) | ![Goals in light mode](docs/screenshots/goals/goals-light.png) |
| Add goal | ![Add goal in dark mode](docs/screenshots/goals/form-dark.png) | ![Add goal in light mode](docs/screenshots/goals/form-light.png) |
| Reached | ![Reached in dark mode](docs/screenshots/goals/reached-dark.png) | ![Reached in light mode](docs/screenshots/goals/reached-light.png) |
| Empty Run | ![Empty Run in dark mode](docs/screenshots/goals/empty-dark.png) | ![Empty Run in light mode](docs/screenshots/goals/empty-light.png) |

## December 23, 2026 · Share a plan and choose who sees progress

Creators can share or revoke one invite, view a Monday–Sunday summary and remove followers. Sign-in and signup preserve the invite in the URL fragment. The join page requires a choice before it creates a private copy. Friends can switch sharing off, leave with an editable copy, or remove it without removing workouts. Today and Calendar credit the creator. Personal plans take priority in weekly charts.

Source saves update copies inside the same transaction, keeping past sessions, rest days and completed or skipped sessions. Each follower gets their own strength templates without the creator's weights. Only followers who opt in contribute session statuses. Plan notes, targets, emails, workout numbers and skip reasons stay private. Apply `0014_plan_sharing.sql` after backing up and before running the new version.

### Verification

- Used synthetic accounts in separate browser contexts on Chrome and WebKit, at 390 and 1280 px in both themes. Created and copied an invite, signed up from the link and joined. Verified the private choice, a disabled Join button until selected, a preview with nine more sessions, already-following and inactive states.
- Logged and skipped sessions as the friend, verified the limited creator view and switched to private. Changed a future workout and removed the original of a completed one. The copy kept the result. A new Legs template started with three sets of eight and no weight. Revocation blocked another account. A retained copy could be edited and received no more changes.
- Checked the dashboard separately at 375 and 390 px. Ran the frozen install, build, three time zones and isolated PostgreSQL tests including account boundaries, the 50-person limit, migration replay and concurrent plan updates.

| 390 px | Dark | Light |
| --- | --- | --- |
| Share | ![Share in dark mode](docs/screenshots/share-plans/share-dark.png) | ![Share in light mode](docs/screenshots/share-plans/share-light.png) |
| Join | ![Join in dark mode](docs/screenshots/share-plans/join-dark.png) | ![Join in light mode](docs/screenshots/share-plans/join-light.png) |
| Followed plan | ![Followed plan in dark mode](docs/screenshots/share-plans/followed-dark.png) | ![Followed plan in light mode](docs/screenshots/share-plans/followed-light.png) |
| Following | ![Following in dark mode](docs/screenshots/share-plans/following-dark.png) | ![Following in light mode](docs/screenshots/share-plans/following-light.png) |

## December 23, 2026 · Log sprints, track times, jumps and power

Track & Jumps uses 19 distinct event keys. Log up to 100 attempts in order, mark timing, review the fastest gate time and set event goals. A result can stand alone in PRs or belong to one workout. Logged attempts appear in the calendar, workout history, weekly summaries and progress charts without changing run mileage. Repeating a session starts with blank attempts. A missing duration is allowed when there is at least one result.

Apply `0015_track_results.sql` after backing up and before running this version. Watches still treat track runs as runs. Import review supports a manual change to Track & Jumps to record attempts later.

### Verification

- Ran the frozen install, production build, test suite in Chicago, UTC and Auckland, and isolated PostgreSQL tests. Covered conversions, event matching, stored precision, retried saves, rollback, ownership, editing dates and attempts, migration replay and separation from distance records.
- Used synthetic workouts in Chrome and WebKit at phone and desktop widths in both themes. Checked a 28.5 in vertical jump, hand timing vs gates, a 1:58.42 800 m, a combined goals and PR toast, deleting the fastest attempt and adding a past 100 m by hand.
- Checked timer drafts across reload, attempts and order on edit, history search, repeats and starting a planned workout. Verified one-day and two-day trends, results in At a glance and calendar details without an invented duration. Compared the requested plum `#8F6A8A` beside Skiing in light and dark mode.

| 390 px | Dark | Light |
| --- | --- | --- |
| Log | ![Log in dark mode](docs/screenshots/track-jumps/log-dark.png) | ![Log in light mode](docs/screenshots/track-jumps/log-light.png) |
| Calendar | ![Calendar in dark mode](docs/screenshots/track-jumps/calendar-dark.png) | ![Calendar in light mode](docs/screenshots/track-jumps/calendar-light.png) |
| Records | ![Records in dark mode](docs/screenshots/track-jumps/prs-dark.png) | ![Records in light mode](docs/screenshots/track-jumps/prs-light.png) |
| Goals | ![Goals in dark mode](docs/screenshots/track-jumps/goal-dark.png) | ![Goals in light mode](docs/screenshots/track-jumps/goal-light.png) |

## December 23, 2026 · Separate distance values and units in PRs & Goals

The full-width unit picker was covering the number field in Add a result and Add goal. The picker now has a labeled column beside the number. Custom distances use the same spacing.

### Verification

- Reproduced approximately 33 px of overlap on Longest distance. With the fix, Chrome and WebKit showed a 12 px gap at 320, 375, 390, 768 and 1280 px in both themes. Changed units and saved and reopened decimal distances for both a goal and a result.
- Added a browser regression check for the actual field widths and their separation in both dialogs.

| Add a result on desktop | Add goal at 390 px |
| --- | --- |
| ![Result and miles in separate columns](docs/screenshots/distance-fields/result-1280-dark.png) | ![Goal and unit on a phone](docs/screenshots/distance-fields/goal-390-light.png) |

## December 23, 2026 · Show pace trends by run type in Progress

Swipe from Weekly volume to Pace in **Progress → Trends → Run**. Filter by run type, include or exclude treadmill runs, and select a week to open its runs in History. Higher points show faster weeks. Dashed lines cross gaps. Out-of-range paces have edit links, and the Other notice opens those runs without guessing a type.

Weekly, monthly and all-time pace now use total time divided by total miles. This gives each mile equal weight, so the Avg Pace card can change. The trend compares the first and last halves of the span from the first matching week through today, rounded down and capped at four weeks per side. Each side needs at least two weeks and two runs. No migration or new endpoint.

### Verification

- The frozen install and production build passed. All 249 tests passed in America/Chicago, UTC and Pacific/Auckland, plus 136 isolated PostgreSQL tests. The 3 mi in 27:00 and 10 mi in 1:40:00 example displayed 9:46 /mi.
- Used synthetic runs in Chrome and WebKit at 390 px and desktop widths in both themes. Checked all four timeframes, a new account, one run, rising and falling trends, a two-week gap, treadmill filtering, custom types, editing Other into Easy and edit links for outliers. Tested keyboard selection, hover, taps, swipes and vertical scrolling.
- A three-chart plan shrank from 1,176 px to 631 px on Pace at phone width and grew back on return. Simulated a failed run list and verified that mileage remained available and Try again restored the missing charts. Rechecked At a glance controls, swipes, keyboard, reduced motion and hidden slides.

| 390 px | Dark | Light |
| --- | --- | --- |
| Easy with a trend | ![Easy with a trend in dark mode](docs/screenshots/pace-trends/easy-dark.png) | ![Easy with a trend in light mode](docs/screenshots/pace-trends/easy-light.png) |
| Tempo with a gap | ![Tempo with a gap in dark mode](docs/screenshots/pace-trends/gap-dark.png) | ![Tempo with a gap in light mode](docs/screenshots/pace-trends/gap-light.png) |
| Empty timeframe | ![Empty timeframe in dark mode](docs/screenshots/pace-trends/empty-dark.png) | ![Empty timeframe in light mode](docs/screenshots/pace-trends/empty-light.png) |

## December 23, 2026 · Show cycling speed and swimming pace in Progress

Added Speed to Bike and Pace to Swim using the Run view’s chart, gestures, week details and History links. Weekly averages use totals. Swim distance converts to one unit for the chart and retains the original unit on each row. No migration.

### Verification

- Tested synthetic rides and mixed pool lengths in Chrome and WebKit on phone and desktop layouts in both themes. Two rides totaling 18 miles in one hour gave 18.0 mph. The same mixed swim week showed 1:34 per 100 m and 1:26 per 100 yd.
- Checked all timeframes, keyboard selection, swiping, gaps, links to History, unit switching, missing distance, empty states and recovery from a failed request. Checked legacy mile swims and a single swim in each pool unit.

| 390 px | Dark | Light |
| --- | --- | --- |
| Speed | ![Speed in dark mode](docs/screenshots/bike-swim-trends/cycling-dark.png) | ![Speed in light mode](docs/screenshots/bike-swim-trends/cycling-light.png) |
| Pace | ![Pace in dark mode](docs/screenshots/bike-swim-trends/swimming-dark.png) | ![Pace in light mode](docs/screenshots/bike-swim-trends/swimming-light.png) |

## December 23, 2026 · Remove weekly speed targets and curve plan lines in Progress

Removed Speed / wk from plan phases and their editor, generator and API. The Speed focus, workout scheduling and records are unchanged. Old saves can include the field. The retired column stays in the database and needs no migration.

Targets and projected running volume now use the same monotone curve as actual mileage. When the values match this week, the previous target supplies the incoming slope for drawing only. The scheduled line and dots still start this week. Weekly totals and tooltips use the original data.

### Verification

- Checked matching and differing plans with synthetic sessions at 390 px and desktop widths in both themes. Compared the actual SVG paths, including a phase change next week, across all four ranges. Checked miles, minutes and sessions, plan-ahead toggling, the current and prior tooltips, cycling bars, and plans with targets only, sessions only or neither.
- Checked the new plan, old phase values, quick edit, full save and sharing. The database retained the old value after a quick edit. A full save replaced the phases and kept the other targets.
- Frozen install and production build passed. All 263 tests passed in Chicago, UTC and Auckland, and all 136 isolated PostgreSQL tests passed.

| 390 px | Dark | Light |
| --- | --- | --- |
| Matching weeks | ![Matching weeks in dark mode](docs/screenshots/plan-lines/match-dark.png) | ![Matching weeks in light mode](docs/screenshots/plan-lines/match-light.png) |
| One different week | ![One different week in dark mode](docs/screenshots/plan-lines/different-dark.png) | ![One different week in light mode](docs/screenshots/plan-lines/different-light.png) |
| Phase planner | ![Phase planner in dark mode](docs/screenshots/plan-lines/planner-dark.png) | ![Phase planner in light mode](docs/screenshots/plan-lines/planner-light.png) |

## December 23, 2026 · Personal and shared plans roll over by date

**Apply [0016_plan_lifecycle.sql](lib/db/migrations/0016_plan_lifecycle.sql) before starting this version.** See the [upgrade steps](README.md#upgrading-an-existing-log).

Progress → Plans now shows Active, Upcoming and Past. Each athlete can schedule one personal plan alongside one group or joined plan. The builder suggests the next available start, warns about conflicts and keeps the draft. Athletes choose how to handle existing overlaps. Ending early keeps results and notes and frees the day for another plan. Moving an upcoming plan shifts its schedule and any event date together.

Both the API and the browser use [the same calendar rules](lib/planning/src/index.ts). Today, Calendar and Progress keep completed and skipped sessions when a schedule ends early. Progress preserves earlier targets across a change of plans. Follower copies receive date changes and keep their own results. When a kept copy would conflict with a personal plan, it goes to Past.

### Verification

- Frozen install and production build passed. All 278 tests passed in each of America/Chicago, UTC and Pacific/Auckland. All 146 isolated PostgreSQL tests passed, including simultaneous saves, joins, watch imports and deletion during a follower save. Compared workout rows before and after plan changes and applied the migration twice to existing overlapping plans.
- Checked synthetic accounts in Chrome and WebKit in dark and light modes at 390 px and desktop widths. Scheduled a future plan, moved it, ended and reopened a plan and started the next one today. Checked Back, refresh, calendar navigation, workout history, an open draft during a conflicting save and the choices for three existing plans.
- Advanced the test clock without reloading. Verified earlier and upcoming targets, split weeks, gaps and mixed units. Checked two accounts sharing a plan, a conflicting invitation, both plans on Today and a kept copy under Past.

| 390 px | Dark | Light |
| --- | --- | --- |
| Active | ![Active in dark mode](docs/screenshots/plan-lifecycle/active-dark.png) | ![Active in light mode](docs/screenshots/plan-lifecycle/active-light.png) |
| Upcoming | ![Upcoming in dark mode](docs/screenshots/plan-lifecycle/upcoming-dark.png) | ![Upcoming in light mode](docs/screenshots/plan-lifecycle/upcoming-light.png) |
| Past | ![Past in dark mode](docs/screenshots/plan-lifecycle/past-dark.png) | ![Past in light mode](docs/screenshots/plan-lifecycle/past-light.png) |
| Overlapping dates | ![Overlapping dates in dark mode](docs/screenshots/plan-lifecycle/overlap-dark.png) | ![Overlapping dates in light mode](docs/screenshots/plan-lifecycle/overlap-light.png) |
| End plan | ![End plan in dark mode](docs/screenshots/plan-lifecycle/end-dark.png) | ![End plan in light mode](docs/screenshots/plan-lifecycle/end-light.png) |
| Several active plans | ![Several active plans in dark mode](docs/screenshots/plan-lifecycle/several-dark.png) | ![Several active plans in light mode](docs/screenshots/plan-lifecycle/several-light.png) |

## December 23, 2026 · End the Scheduled line where the schedule ends

In Progress → Trends, each plan’s final saved session in any sport or marked rest day determines the last scheduled week. A week without runs inside that schedule can still be zero. Future targets continue on their own and the tooltip says “Not scheduled yet.” A partial week shows the last scheduled date. If no targets continue, the graph stops with the schedule.

Matching lines borrow neighboring targets only to calculate the curve. Hidden points add no dots or segments. Each plan’s schedule stops independently, so the line can resume after a gap. No API change or migration is required.

### Verification

- Checked a 12-week plan in Chrome and WebKit at 390 and 1360 px in both themes. Checked the final curve against the target path, a fifth week added, an internal zero, separate plans, partial and future tooltips, cycling and strength bars, and turning **Show plan ahead** off and on. Screenshots use synthetic data.
- Frozen install and production build passed. All 287 tests passed in each of America/Chicago, UTC and Pacific/Auckland.

| 390 px | Dark | Light |
| --- | --- | --- |
| With targets | ![With targets in dark mode](docs/screenshots/schedule-line-end/targets-dark.png) | ![With targets in light mode](docs/screenshots/schedule-line-end/targets-light.png) |
| Without targets | ![Without targets in dark mode](docs/screenshots/schedule-line-end/schedule-dark.png) | ![Without targets in light mode](docs/screenshots/schedule-line-end/schedule-light.png) |

## December 23, 2026 · Race events, countdowns and a plan offer

**Apply [0017_events.sql](lib/db/migrations/0017_events.sql) before running the new version.** The [upgrade instructions](README.md#upgrading-an-existing-log) include the command. The new table, routes and generated client store private events independently of training data.

Add an event on any future date or today, see it on Calendar and count down on the dashboard. Goals use the same whole weeks from 14 days out. [planOffer](artifacts/training-log/src/lib/event-plan.ts) picks the first eligible race with no active plan, no upcoming coverage and no dismissal. **Not now** persists across devices and moving the event resets that choice. Plan and race dates remain independent.

### Verification

- On synthetic accounts in Chrome and WebKit, checked the dashboard, both themes at 390 and 1360 px, adding a marathon 20 weeks away, creating a plan, deleting it, dismissing the offer, refreshing and rescheduling. Checked same-day event, race session and logged result, empty days, month navigation, Add to calendar, plan defaults, group and template choices, retry, double submits and failed dismissal.
- Applied the migration twice on existing test data and checked account isolation, deletion, validation, follower privacy and unchanged totals and workouts.
- Regenerated the API client and validators. Frozen install and production build passed. All 298 tests passed in each of America/Chicago, UTC and Pacific/Auckland, plus all 150 isolated PostgreSQL tests.

| 390 px | Dark | Light |
| --- | --- | --- |
| Plan offer | ![Plan offer in dark mode](docs/screenshots/events/offer-dark.png) | ![Plan offer in light mode](docs/screenshots/events/offer-light.png) |
| Countdown only | ![Countdown only in dark mode](docs/screenshots/events/countdown-dark.png) | ![Countdown only in light mode](docs/screenshots/events/countdown-light.png) |
| Month | ![Month in dark mode](docs/screenshots/events/month-dark.png) | ![Month in light mode](docs/screenshots/events/month-light.png) |
| Day panel | ![Day panel in dark mode](docs/screenshots/events/day-dark.png) | ![Day panel in light mode](docs/screenshots/events/day-light.png) |
| Event dialog | ![Event dialog in dark mode](docs/screenshots/events/dialog-dark.png) | ![Event dialog in light mode](docs/screenshots/events/dialog-light.png) |

## December 23, 2026 · Repeat a plan or start a new one from your own

Open **Repeat** in Past, **More → Repeat plan** from an active or upcoming plan, or **New Plan → My plans**. The new dates preserve weekdays by default and can finish on race day. The form previews workouts, rest days, unused weeks and missing templates. A race that's too close offers another plan or the Custom builder.

A transaction copies the full written schedule and phase targets with fresh plan, phase and session IDs. It keeps available strength template links and copies overall notes only on request. Outcomes, followers, invites and early endings stay with the original. Free days through the last scheduled workout or marked rest day count as rest. Schedule explains when later workouts become editable. No migration is needed.

### Verification

- Confirmed the events table and Scheduled line cutoff on main first. The frozen install and production build passed. All 305 tests passed in each of America/Chicago, UTC and Pacific/Auckland. All 155 isolated PostgreSQL tests passed.
- Verified ownership, competing requests, a concurrent deletion, results and watch imports, original row snapshots, sharing, a kept copy, legacy targets and start dates, and calendar shifts across leap days, New Year and daylight saving changes.
- In Chrome and WebKit at 390 px and desktop widths, checked both themes with made-up accounts. Repeated completed and early-ended plans, moved a repeat, lined up a race, tested a short lead time, resolved conflicts, retried a failed save and checked Back, refresh and a double click. A run logged on the repeat remained in History after deleting the repeat.
- Paged through all three months of a 10-week repeat. Checked all 20 workout dates, the final Scheduled week and saving one change without losing later workouts. Verified Rest day in week eight and the scheduling prompt after the last workout.

| 390 px | Dark | Light |
| --- | --- | --- |
| Past plan | ![Past plan in dark mode](docs/screenshots/repeat-plan/past-dark.png) | ![Past plan in light mode](docs/screenshots/repeat-plan/past-light.png) |
| My plans | ![My plans in dark mode](docs/screenshots/repeat-plan/form-dark.png) | ![My plans in light mode](docs/screenshots/repeat-plan/form-light.png) |
| Weekday change | ![Weekday change in dark mode](docs/screenshots/repeat-plan/weekday-dark.png) | ![Weekday change in light mode](docs/screenshots/repeat-plan/weekday-light.png) |
| New plan | ![New plan in dark mode](docs/screenshots/repeat-plan/created-dark.png) | ![New plan in light mode](docs/screenshots/repeat-plan/created-light.png) |

## December 24, 2026 · Race goals, countdowns and events in Schedule

**Apply [0018_event_goals.sql](lib/db/migrations/0018_event_goals.sql) before running the new version.** The [upgrade instructions](README.md#upgrading-an-existing-log) include the command. Choose a distance and goal time when supported or write a short goal for any event. Calendar shows a countdown on each upcoming race, Today shows race-day details, and the next future event appears below At a glance.

Schedule shows private events automatically as the editing window advances. **Add to plan** creates an independent competition session. Only added sessions count toward weekly totals. Notes, location and written goals stay private. Group plans and plans with followers omit the goal time. Competition sessions can cover the full event time and distance range. Distances that round to zero miles stay on the event.

### Verification

- The frozen install and production build passed. All 317 tests passed in each of America/Chicago, UTC and Pacific/Auckland. All 159 isolated PostgreSQL tests passed. Migration 0018 ran twice against existing test events without changing their prior fields.
- Tested the dialog, pace, calendar list and grid, dashboard ordering, race day with and without workouts, plan loading failures, calendar edits, two-week and monthly scheduling, unsaved changes, saved rest days and session totals in Chrome and WebKit at 390 and 1360 px in both themes using synthetic data.
- Checked field limits, units, partial updates, sport changes, past events, privacy in invitation previews and follower copies, multiple events on one day and the moving programming window.

| 390 px | Dark | Light |
| --- | --- | --- |
| Event dialog | ![Event dialog in dark mode](docs/screenshots/event-goals/dialog-dark.png) | ![Event dialog in light mode](docs/screenshots/event-goals/dialog-light.png) |
| Month | ![Month in dark mode](docs/screenshots/event-goals/month-dark.png) | ![Month in light mode](docs/screenshots/event-goals/month-light.png) |
| Upcoming event | ![Upcoming event in dark mode](docs/screenshots/event-goals/closed-dark.png) | ![Upcoming event in light mode](docs/screenshots/event-goals/closed-light.png) |
| Expanded events | ![Expanded events in dark mode](docs/screenshots/event-goals/open-dark.png) | ![Expanded events in light mode](docs/screenshots/event-goals/open-light.png) |
| Race day in Schedule | ![Race day in Schedule in dark mode](docs/screenshots/event-goals/schedule-dark.png) | ![Race day in Schedule in light mode](docs/screenshots/event-goals/schedule-light.png) |
| Next event | ![Next event in dark mode](docs/screenshots/event-goals/dashboard-dark.png) | ![Next event in light mode](docs/screenshots/event-goals/dashboard-light.png) |
| Race day on Today | ![Race day on Today in dark mode](docs/screenshots/event-goals/today-dark.png) | ![Race day on Today in light mode](docs/screenshots/event-goals/today-light.png) |

## December 24, 2026 · Progress follows the selected timeframe

The Progress menu controls totals, best lifts, activity breakdowns and charts through the athlete's local day. The stats endpoints now filter totals by weeks unless allTime=true. The API supplies the first workout date for the All time caption and to tell an empty period from a new account. Future workouts and scheduled training stay out of logged totals. No migration is needed.

The cards keep their size and show placeholders while a new period loads. Changing periods keeps the carousel position and exercise, run type and swim unit selections. Charts include four to 260 weeks of history. Longer histories retain all their totals, use years on chart dates and keep markers on selected and isolated weeks. Plan previews still extend beyond today.

### Verification

- The frozen install and production build passed. All 326 tests passed in each of America/Chicago, UTC and Pacific/Auckland. All 163 isolated PostgreSQL tests passed. API coverage includes Monday and Sunday boundaries, the athlete's date, future entries, fractional totals, filtering, empty history and account isolation.
- In Chrome and WebKit at 390 and 1360 px in both themes, used 18 months of synthetic workouts. Checked all five selections for Run and Strength and the four-week and All time views for Bike, Swim, Track & Jumps, Sports and Sauna. Checked that planned mileage never entered the cards.
- Tested a delayed response, retry on Pace, a period with older history, empty and single-workout accounts, the five-year limit, chart interaction by touch, hover and keyboard, and retained filters after a swipe.

| 390 px | Dark | Light |
| --- | --- | --- |
| Run · Last 4 Weeks | ![Run · Last 4 Weeks in dark mode](docs/screenshots/progress-timeframe/run-four-dark.png) | ![Run · Last 4 Weeks in light mode](docs/screenshots/progress-timeframe/run-four-light.png) |
| Run · All time | ![Run · All time in dark mode](docs/screenshots/progress-timeframe/run-all-dark.png) | ![Run · All time in light mode](docs/screenshots/progress-timeframe/run-all-light.png) |
| Strength · Last 12 Weeks | ![Strength · Last 12 Weeks in dark mode](docs/screenshots/progress-timeframe/strength-twelve-dark.png) | ![Strength · Last 12 Weeks in light mode](docs/screenshots/progress-timeframe/strength-twelve-light.png) |
| Strength · All time | ![Strength · All time in dark mode](docs/screenshots/progress-timeframe/strength-all-dark.png) | ![Strength · All time in light mode](docs/screenshots/progress-timeframe/strength-all-light.png) |
| Best lifts · Last 12 Weeks | ![Best lifts · Last 12 Weeks in dark mode](docs/screenshots/progress-timeframe/bests-dark.png) | ![Best lifts · Last 12 Weeks in light mode](docs/screenshots/progress-timeframe/bests-light.png) |
| Personal records · All time | ![Personal records · All time in dark mode](docs/screenshots/progress-timeframe/records-dark.png) | ![Personal records · All time in light mode](docs/screenshots/progress-timeframe/records-light.png) |

## December 24, 2026 · Race results and upcoming competitions

A race workout can link to one private calendar event. Choose it while logging, finishing a timed session or editing a workout. Race days also offer direct logging and a way to link a saved workout. The result compares elapsed time to the current goal and shows the distance and pace or speed from the workout. A written goal remains visible without a score.

Calendar and Dashboard combine private events with scheduled competitions from personal and shared plans. The nearest race appears first. A matching scheduled copy shares a single row with the event. A completed result leaves the upcoming list and stays on its calendar day.

Apply [0019_event_results.sql](lib/db/migrations/0019_event_results.sql) before restarting the API. The link keeps the event and workout independent of plan completion. The API checks ownership, sport and competition status, and saves the link and workout in one transaction.

### Verification

- The frozen install and production build passed. All 338 tests passed in each of America/Chicago, UTC and Pacific/Auckland. All 172 isolated PostgreSQL tests passed, including migration reruns, account isolation, concurrent saves, edits, rollback, deletion and independent plan completion.
- Chrome and WebKit at 390 and 1360 px in both themes used synthetic races. A 3:28:35 marathon against 3:30:00 showed 1:25 under goal. Editing, unlinking and relinking updated the result without a second workout. Checked ordering, same-day starts, duplicate suppression and opening the nearest race across months.
- Checked swimming in yards, cycling speed, a time-only multi-sport race, a written strength goal and linking a previously logged run. The timed workout test restored a paused draft, confirmed that repeating starts unlinked, and retried a lost save response with one result.

| 390 px | Dark | Light |
| --- | --- | --- |
| Log a race | ![Log a race in dark mode](docs/screenshots/race-results/logging-dark.png) | ![Log a race in light mode](docs/screenshots/race-results/logging-light.png) |
| Race day | ![Race day in dark mode](docs/screenshots/race-results/result-dark.png) | ![Race day in light mode](docs/screenshots/race-results/result-light.png) |
| Workout history | ![Workout history in dark mode](docs/screenshots/race-results/history-dark.png) | ![Workout history in light mode](docs/screenshots/race-results/history-light.png) |
| Upcoming events | ![Upcoming events in dark mode](docs/screenshots/race-results/calendar-dark.png) | ![Upcoming events in light mode](docs/screenshots/race-results/calendar-light.png) |
| Next event | ![Next event in dark mode](docs/screenshots/race-results/upcoming-dark.png) | ![Next event in light mode](docs/screenshots/race-results/upcoming-light.png) |

## December 24, 2026 · Race history in PRs

[Race history](http://127.0.0.1:5173/prs?tab=races) brings together logged races and competitions across activities. The year and activity filters stay selected after edits. Linked events show the goal beside the finish, the time difference, pace or speed where relevant, and any written goal. Only finishes with a time goal count toward the goal tally. The list keeps unlinked workouts available to match and separates past calendar events that still need results.

The activity and lift list endpoints accept an optional competition filter so this view can skip ordinary workouts. No migration is required.

### Verification

- Frozen install and production build passed. All 343 tests passed in each of America/Chicago, UTC and Pacific/Auckland. All 174 isolated PostgreSQL tests passed. Checks covered same-numbered workouts across sports, year boundaries, future entries, ownership and filter combinations.
- Chrome and WebKit at 390 and 1360 px in both themes showed synthetic run, bike, swim, strength and multi-sport results. Checked exact, over and under goal finishes, linking and editing older workouts, a track meet without a session time, 31 results, empty history, error recovery and logging an older event. The filters survived reloads and edits. The default Goals & records view kept its activity selector and loaded independently.

| Race history | Dark | Light |
| --- | --- | --- |
| 390 px | ![Race history at 390 px in dark mode](docs/screenshots/race-history/all-390-dark.png) | ![Race history at 390 px in light mode](docs/screenshots/race-history/all-390-light.png) |
| 1360 px | ![Race history at 1360 px in dark mode](docs/screenshots/race-history/all-1360-dark.png) | ![Race history at 1360 px in light mode](docs/screenshots/race-history/all-1360-light.png) |

## December 24, 2026 · Missing finish times in Race history

When a linked race has a time goal but no recorded finish time, PRs now shows **No finish time** alongside the target. Track attempts or strength results remain visible, as does any written goal. The tally includes only races with both a target and a finish time.

### Verification

Reproduced the conflicting label with synthetic track and strength results. Checked the corrected results and goal count in Chrome and WebKit at 390 and 1360 px across both themes. The production build, 344 tests in each of America/Chicago, UTC and Pacific/Auckland, and 174 isolated PostgreSQL tests passed.

## December 24, 2026 · Workout pages and watch recordings

Every workout opens its own page with the original logged stats and actions. Heart rate, smoothed pace or cycling speed share a cursor and switch between time and distance. Select laps or calculated splits to highlight them. Additional measurements and graphs are shown when available.

Recent Garmin syncs start up to five downloads in the background. Older Garmin workouts and COROS workouts load when opened. COROS sync reuses any files it already downloaded. Saved graphs survive disconnects. An athlete can attach a matching FIT or TCX file when no recording can be loaded. GPX and Strava stay summary-only. The database stores private numeric readings, never the original file or GPS coordinates.

### Verification

- Frozen install and production build passed. 357 tests passed in each of America/Chicago, UTC and Pacific/Auckland, plus 196 isolated PostgreSQL and API tests. Migration 0020 ran twice against existing test data.
- Checked synthetic workouts in Chrome and WebKit at 390 and 1360 px, dark and light. Tested navigation from all five sections, old links, edit and repeat, the provider status messages, FIT import, attaching a file, wrong dates and failed graph uploads. Covered a run with a five-minute pause, a treadmill, ride, swim, row without HR, watch strength and a manual run.
- Tested 2,000 points, arrow keys, distance mode, lap selection and simulated touch dragging and vertical scrolling. Heart rate has 8.15:1 contrast on the light card and 6.95:1 on the dark card.
- Used generated FIT data and simulated Garmin and COROS responses. No live Garmin, COROS or Strava account or physical phone was tested.

| 390 px | Dark | Light |
| --- | --- | --- |
| Run with a pause | ![Run with a pause in dark mode](docs/screenshots/workout-graphs/run-390-dark.png) | ![Run with a pause in light mode](docs/screenshots/workout-graphs/run-390-light.png) |
| Bike ride | ![Bike ride in dark mode](docs/screenshots/workout-graphs/ride-390-dark.png) | ![Bike ride in light mode](docs/screenshots/workout-graphs/ride-390-light.png) |
| Watch strength session | ![Watch strength session in dark mode](docs/screenshots/workout-graphs/lift-390-dark.png) | ![Watch strength session in light mode](docs/screenshots/workout-graphs/lift-390-light.png) |
| Run logged by hand | ![Run logged by hand in dark mode](docs/screenshots/workout-graphs/manual-390-dark.png) | ![Run logged by hand in light mode](docs/screenshots/workout-graphs/manual-390-light.png) |

## December 24, 2026 · Say a set

The sticky header in a strength workout now accepts typed or keyboard-dictated sets. A preview shows the exercise and target rows before confirmation. Unclear numbers stay in the field for correction. Undo restores all rows affected by the last entry. The app parses text locally and saves the same checked sets as manual entry.

### Verification

- The frozen install and production build passed. All 369 tests passed in each of America/Chicago, UTC and Pacific/Auckland. The 12 new tests cover number words from zero to 999, matching, row selection, Undo and equivalence with manual entry.
- Checked a synthetic template in Chrome and WebKit at 390 and 1360 px, dark and light. Verified a single entry on double Return, three checked sets after reload, selection among similar names, previous rows, offline use, rejected input, Undo and the saved lift.
- Keyboard navigation and focus passed. Guidepup’s virtual screen reader announced the preview once, then the logged entry and Undo confirmation. Axe found no violations in the open form. A physical iPhone and native VoiceOver were unavailable.

| 390 px | Dark | Light |
| --- | --- | --- |
| Preview | ![Preview in dark mode](docs/screenshots/say-a-set/preview-dark.png) | ![Preview in light mode](docs/screenshots/say-a-set/preview-light.png) |
| Ambiguous numbers | ![Ambiguous numbers in dark mode](docs/screenshots/say-a-set/unsure-dark.png) | ![Ambiguous numbers in light mode](docs/screenshots/say-a-set/unsure-light.png) |
| Logged set and Undo | ![Logged set and Undo in dark mode](docs/screenshots/say-a-set/undo-dark.png) | ![Logged set and Undo in light mode](docs/screenshots/say-a-set/undo-light.png) |

## December 24, 2026 · Training buddy

The dashboard now shows up to two suggestions between Done today and Last 7 days. Eight local rules use the athlete’s log, active schedule, events and training preferences. **Why?** gives the reason and links to a study where applicable. The plan suggestion and the builder use the same ranking. Opening a suggested plan selects it without saving.

**Not now** reveals the next tip and offers **Undo**. Dismissals and the **Show training tips** switch in Profile are specific to each account in this browser. No migration, API change, new package, AI model or external service is required.

### Verification

- The frozen install and production build passed. All 383 tests passed in each of America/Chicago, UTC and Pacific/Auckland. All 196 API tests passed with isolated PostgreSQL databases.
- Used synthetic accounts in Chrome and WebKit at 390 and 1360 px in both themes. Four runs up to 8 mi and a planned 12 mi run showed a 50% increase. Editing the session to 8.5 mi removed the tip. Skipping yesterday’s session removed its reminder on return to the dashboard.
- Checked Undo and keyboard focus, dismissal after reload, two accounts in one browser, the Profile switch, blocked browser storage and a failed history request. Checked new accounts, preselected plans, unknown template links and that opening the builder created no plan.
- Checked keyboard navigation and focus. Guidepup’s virtual screen reader opened **Why?**, read the explanation and disclaimer and activated the study link. The test intercepted navigation before any external request. Axe reported no violations on the open card. Native VoiceOver and a physical phone were not tested.

| 390 px | Dark | Light |
| --- | --- | --- |
| Training buddy | ![Dashboard tips in dark mode](docs/screenshots/training-buddy/card-390-dark.png) | ![Dashboard tips in light mode](docs/screenshots/training-buddy/card-390-light.png) |
| Why? | ![Explanation and study in dark mode](docs/screenshots/training-buddy/why-390-dark.png) | ![Explanation and study in light mode](docs/screenshots/training-buddy/why-390-light.png) |
| Profile | ![Training tips setting in dark mode](docs/screenshots/training-buddy/profile-390-dark.png) | ![Training tips setting in light mode](docs/screenshots/training-buddy/profile-390-light.png) |

## December 24, 2026 · Detect intervals, tempo and heart rate drift

Recorded runs, rides and rows now show a summary above the graphs. Numbered bands line up with the repeats table. Steady efforts can show the change in heart rate relative to pace or cycling power. Profile can show the highest reliable ten-second reading from the last year. The athlete decides whether to use it.

Apply [0021](lib/db/migrations/0021_workout_detection.sql) before starting this version. Only eligible watch imports can get a type automatically. A later change to max heart rate can recheck those decisions. The athlete can always correct a type. Opening an older analysis after a rules update only refreshes the summary.

The rules ignore the five seconds on either side of a stop and require a real recovery before counting another effort. Tempo requires usable pace for at least 85% of a counted minute and checks the first and last minute against each other to avoid labeling a progression run.

### Verification

- The frozen install and production build passed. All 408 tests passed in each of America/Chicago, UTC and Pacific/Auckland. All 209 API tests passed using disposable PostgreSQL databases.
- Seeded one-second and five-second recordings covered interval boundaries, hill repeats, walking, strides, stops, tempo blocks, progression, sensor failures and drift. The four-hour, one-second recording finished in under one second.
- Checked a synthetic FIT import in Chrome and WebKit at 390 and 1360 px in dark and light. The run became Interval and appeared under Interval in Progress. Selecting repeat 3 highlighted both graphs. Checked Change, Keep Easy, Use Interval, reload, missing maximum, Profile validation, drift details, rides with and without power and an indoor row.
- API checks covered a second sync after an athlete’s correction, simultaneous edits, notes-only edits, separate accounts, race and plan links, duplicate review and a failed analysis. Ran migration 0021 twice on old data, including a file edited before the first sync.
- All checks used generated workouts. No real watch account, personal activity file or physical phone was used.

| 390 px | Dark | Light |
| --- | --- | --- |
| Interval run | ![Interval run in dark mode](docs/screenshots/workout-detection/interval-390-dark.png) | ![Interval run in light mode](docs/screenshots/workout-detection/interval-390-light.png) |
| Tempo run | ![Tempo run in dark mode](docs/screenshots/workout-detection/tempo-390-dark.png) | ![Tempo run in light mode](docs/screenshots/workout-detection/tempo-390-light.png) |
| Easy run with drift | ![Easy run with drift in dark mode](docs/screenshots/workout-detection/easy-390-dark.png) | ![Easy run with drift in light mode](docs/screenshots/workout-detection/easy-390-light.png) |
| Unclear effort | ![Unclear effort in dark mode](docs/screenshots/workout-detection/unclear-390-dark.png) | ![Unclear effort in light mode](docs/screenshots/workout-detection/unclear-390-light.png) |

## December 25, 2026 · Calendar Week view and week start

Calendar now has a **Month | Week** switch. Both views follow one date, show the same entries and open the same details. Week keeps seven readable rows across month and year boundaries. The browser remembers the view and defaults to Month.

**Settings → Calendar** saves Monday, Sunday or Saturday to the account using `PATCH /profile/calendar`. The month grid now starts on Monday unless the athlete changes it. Training weeks, targets, Copy week, plan schedules and Progress still use Monday through Sunday.

Before starting the updated app, run this from `Unified-Fitness-Training-App/` with the existing database configured.

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0022_calendar_week.sql
```

### Verification

The frozen install and production build passed. All 419 tests passed in each of America/Chicago, UTC and Pacific/Auckland. All 211 API tests passed against disposable PostgreSQL databases, including rerunning 0022 and preserving other accounts and profile fields.

- Checked midnight rollovers at all three week starts with a simulated browser clock. Date tests include leap day, clock changes, navigation and New Year.
- Tested with made-up workouts in Chrome and WebKit at 390 and 1360 px in light and dark. Checked January edits from December, dashboard links, Back, ten view changes, five entries on one day, a new account, shared preferences across browsers and unchanged Monday training weeks.
- Delayed and blocked one month, then retried it. The other month stayed usable and the second load did not scroll. Also tested blocked storage and a failed preference save.
- Keyboard and Guidepup virtual screen reader checks passed. Axe found no violations on the Week card. Native VoiceOver and a physical phone were unavailable.

| View | Dark | Light |
| --- | --- | --- |
| Dec 28 – Jan 3 · 390 px | ![Dec 28 – Jan 3 · 390 px in dark mode](docs/screenshots/calendar-week/week-390-dark.png) | ![Dec 28 – Jan 3 · 390 px in light mode](docs/screenshots/calendar-week/week-390-light.png) |
| Month · 390 px | ![Month · 390 px in dark mode](docs/screenshots/calendar-week/month-390-dark.png) | ![Month · 390 px in light mode](docs/screenshots/calendar-week/month-390-light.png) |
| Settings · 390 px | ![Settings · 390 px in dark mode](docs/screenshots/calendar-week/setting-390-dark.png) | ![Settings · 390 px in light mode](docs/screenshots/calendar-week/setting-390-light.png) |
| Dec 28 – Jan 3 · 1360 px | ![Dec 28 – Jan 3 · 1360 px in dark mode](docs/screenshots/calendar-week/week-1360-dark.png) | ![Dec 28 – Jan 3 · 1360 px in light mode](docs/screenshots/calendar-week/week-1360-light.png) |
| Month · 1360 px | ![Month · 1360 px in dark mode](docs/screenshots/calendar-week/month-1360-dark.png) | ![Month · 1360 px in light mode](docs/screenshots/calendar-week/month-1360-light.png) |
| Settings · 1360 px | ![Settings · 1360 px in dark mode](docs/screenshots/calendar-week/setting-1360-dark.png) | ![Settings · 1360 px in light mode](docs/screenshots/calendar-week/setting-1360-light.png) |

## December 25, 2026 · Use the selected week start for Progress and training plans

**Settings → Calendar** now controls which days count toward a training week throughout the app. A Sunday start groups Sunday through Saturday in Progress, week totals, the scheduling grid for new and existing plans, Copy week, follower summaries and Training buddy. Monday remains the default. Saturday is also available.

Changing the setting regroups history without moving sessions, changing plan dates or changing another athlete’s view. At a glance still shows the most recent seven days. This extends the behavior introduced in #45 and needs no further migration.

### Verification

The frozen install and production build passed. All 426 tests passed in each of America/Chicago, UTC and Pacific/Auckland. All 212 PostgreSQL API tests passed, including account-specific run and lift weeks.

Checked the same synthetic data in mobile Chromium at 390 px in dark mode and desktop WebKit at 1360 px in light mode. Switching from Sunday to Saturday changed actual mileage from 17 to 21 and planned mileage from 14.1 to 18.1. The graph dates, scheduling grid and Copy week preview all changed together.

| Sunday in Progress | Sunday in scheduling |
| --- | --- |
| ![Progress](docs/screenshots/training-week-start/progress.png) | ![Schedule](docs/screenshots/training-week-start/planner.png) |

## December 25, 2026 · Google Calendar sync

**Settings → Connected apps → Google Calendar** sends planned workouts with a start time from today through 60 days ahead to a separate Unified Fitness calendar. It checks every minute and when the server starts. Calendar settings link to the card. Plan editing shows a hint for missing times.

- Google receives titles, dates, start and end times, time zone, planned activity details, plan name and session notes. Unspecified durations use one hour. Events are busy, use the calendar’s own alerts and have no guests.
- Logged results, heart rate, exercise lists, skip reasons, untimed workouts and races added separately through **Add event** stay in the app. The app requests only `calendar.app.created`. It never imports Google edits.
- The API stores encrypted access and refresh tokens in `calendar_connections` using the existing credential key. `calendar_entries` stores event references and hashes by athlete, plan and session, including after a plan disappears. Disconnect clears credentials and offers to remove or keep the calendar.
- A saved time zone determines the date range and session times. Travel never changes it automatically. Changes in the app replace edits in Google only when the session changes. Past events remain after a plan ends.

Apply migration **0023** from `Unified-Fitness-Training-App/` before starting the new API.

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0023_google_calendar.sql
```

Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` on the server and restart. Keep the credential key private and stable. Only the Google account that created the Personal mode client can connect. The [setup guide](https://github.com/kloeffler-sys/Personal-Projects/blob/main/Unified-Fitness-Training-App/README.md#google-calendar) covers Mac and hosted addresses.

### Verification

The frozen install and production build passed. All 426 tests passed in each of America/Chicago, UTC and Pacific/Auckland. All 236 API tests passed with PostgreSQL.

- Used a fake Google service, test accounts and disposable databases. The tests cover both clock changes, the 60-day cutoff, shared plans, concurrent workers, 100 paced writes, retries after lost responses, permission failures, account isolation, disconnects and running migration 0023 twice. Existing watch credentials still opened.
- Checked Chromium and WebKit at 390 and 1360 px in both themes. Verified setup guidance, links to missing times, reconnect, changing zones, both disconnect choices, the Start time hint and simulated phone and hosted addresses. Rechecked Sunday and Saturday graphs, scheduling and Copy week with the changes together.
- With the actual app and database against the fake service, four accounts retained their connections after restart. Automatic edits, skips and removals took about 61 seconds. Ending plans cleared future events in about 57 seconds and kept past events. Reconnecting avoided duplicates. Edits and deletions on the fake Google side were left alone until the planned workout changed.
- No live Google sign-in or real Calendar API calls were made. Real phone timing, alerts and Google's treatment of a deleted event after an app edit remain unverified. The screenshots show synthetic examples.

| View | Dark | Light |
| --- | --- | --- |
| Not connected · 390 px | ![Not connected · 390 px in dark mode](docs/screenshots/google-calendar/disconnected-390-dark.png) | ![Not connected · 390 px in light mode](docs/screenshots/google-calendar/disconnected-390-light.png) |
| Connected · 390 px | ![Connected · 390 px in dark mode](docs/screenshots/google-calendar/connected-390-dark.png) | ![Connected · 390 px in light mode](docs/screenshots/google-calendar/connected-390-light.png) |
| Missing times · 390 px | ![Missing times · 390 px in dark mode](docs/screenshots/google-calendar/missing-390-dark.png) | ![Missing times · 390 px in light mode](docs/screenshots/google-calendar/missing-390-light.png) |
| Reconnect · 390 px | ![Reconnect · 390 px in dark mode](docs/screenshots/google-calendar/reconnect-390-dark.png) | ![Reconnect · 390 px in light mode](docs/screenshots/google-calendar/reconnect-390-light.png) |
