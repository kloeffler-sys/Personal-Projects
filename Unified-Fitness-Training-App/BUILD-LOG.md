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
