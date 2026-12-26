# Unified Fitness Training

A personal training log for athletes who lift and train for endurance events. Log a run, a ride and a strength session on the same day, then review them together without losing the numbers that matter for each sport.

[Build history and test results](BUILD-LOG.md) · [Next milestones](#next-milestones) · [Local setup](#run-locally) · [Open on your phone](#open-on-your-phone)

**Status — multi-athlete prototype.** Sign in to access your training history, profile, plans and connections. Each account has a separate log. Before upgrading an existing database, follow the [first account steps](#upgrading-an-existing-log).

## What works today

| Workflow | What you can do | Current limit |
| --- | --- | --- |
| Accounts | Create an account with email and password, return to your previous screen after signing in and sign out from Settings. | No email verification or password recovery yet. |
| Today | See all of today's sessions in time order at the top of the dashboard. Start, log, link or skip from the card. **Quick start** opens the regular workout picker. | **Rest day** appears when each active plan marks today for rest or has an empty day inside its saved window. A saved rest day still counts if you later shorten that window. You can dismiss **No active plan** in this browser. |
| Done today | See today's saved workouts, total time, miles and lifting volume. Open or edit an entry and see which planned session it fulfilled. | Appears after the first log of the local day. The totals use actual workouts, including any extra sessions. |
| Log Activity | Choose Strength, Run, Track & Jumps, Bike, Swim, Rowing, Skiing, Hike/Ruck, Elliptical, StairMaster, Conditioning, Sports, Mobility or Sauna and record a completed session. | Manual entries are saved when submitted. Use Workout for a timer and a recoverable draft. |
| Edit a workout | Correct any of the 14 activities from History, Calendar or the dashboard. Reorder exercises and sets, update exact durations and review the revised totals. | Unlink a planned workout before changing its sport. You can switch among the 11 timed activities. Moving between running, strength and timed activities requires deleting and logging again. |
| Active workout | Start from a sport, scheduled session, template or previous workout. Pause and resume the timer. A scheduled workout keeps its plan link across reloads. | One draft per browser and site address. No GPS recording or cross-device sync. |
| Strength | Compare the last weight and reps for each set, check off sets and see completed volume. Save a named session, review the details and repeat it. | Templates provide one default set pattern per exercise. Repeat a saved workout to reuse different numbers for each set. |
| Running | Record time, distance, pace, run type, heart rate, elevation, treadmill incline, effort and notes. Review mileage and personal records. | Strava import is manual and run-focused. Live authorization and import still need testing. |
| Sports | Select a sport or name your own with **Other**. Add Practice or Game, duration, optional distance, effort and notes. **By sport** compares sessions and time in Progress when you log more than one sport. | Plan by sessions or minutes. A logged distance stays with Sports. A game uses the magenta Sports color unless you select **Race / competition**. |
| Cross-training | Choose a type such as Indoor row, Ruck, SkiErg, Hyrox or Yoga. Log time, effort and notes, plus distance and carried weight where applicable. | Enter Rowing and SkiErg distances in meters. All other distances use miles. |
| Review | **Dashboard → At a glance** shows seven days of totals and swipeable charts. Tap a stat to change the bars. Recent activity lists five workouts. **Calendar → Month or Week** compares planned and actual results and strikes through skipped sessions. | Scheduled sessions stay out of totals and records. Use **Progress** for long-term charts. |
| Calendar and competitions | Switch between **Month** and a seven-day **Week** list without losing your place. The browser remembers the view and the legend follows the visible dates. Regular runs share a teal swatch. A red trophy identifies a race or competition in any sport. Choose **Race** as the logged run type or check **Race / competition** on a lift, timed activity or planned session. | A planned competition has a dashed red border until you complete or skip it. Run types remain visible in event titles and day details. |
| Race events | **Calendar → Add event** puts a private flag on any date from today onward. Calendar and Dashboard count down to the nearest event or scheduled competition. | Link a race workout to compare your finish time with your goal. Only the workout counts toward training totals. |
| Appearance | Choose graphite dark mode, light mode or your system setting. IBM Plex Sans and tabular Plex Mono come with the app. Blue marks actions, green marks completed work and gold or silver marks achievements. | Theme choice is local to the browser. Installed production builds cache the fonts for offline use. |
| Plans | Choose sports, estimate weekly volume by phase and schedule individual days. Scan a plan or use a preset. | Schedule up to a month ahead. Set rough targets for the full plan. |
| This week | See draft miles, minutes or sessions alongside each sport’s target. Select a missing distance or duration to open its day. Each calendar row shows the primary sport’s total. | Counts planned and completed sessions at planned values across the whole selected week, including read-only days. Skipped sessions are excluded. |
| Copy week | Repeat a full weekly schedule for up to four weeks. Preview the count, miles and each destination week’s totals against targets, then add alongside existing training or replace planned sessions. | Only dates inside the programming window and plan are editable. Completed and skipped results stay on their original sessions. Choose **Save day** or **Finish Scheduling** to keep the copies. |
| Weekly volume | In **Progress → Trends**, compare completed training, remaining scheduled work and your projection with the weekly target. **Show plan ahead** shows scheduled work through the last scheduled week. Targets continue after it. | Charts look ahead up to 12 weeks. A saved session in any sport or a marked rest day counts toward the last scheduled week. Tap that week to see how far you’ve scheduled if it ends midweek. |
| Scheduled sessions | Set time, minutes, optional miles and run settings. Duplicate a session for the same day or move the copy. From Today, Calendar or Plans, start, log, link or skip it. | Plan miles for Run, Bike, Swim, Skiing (except SkiErg), Hike/Ruck, Elliptical and StairMaster. Actual distance starts blank. **Link existing** searches the same sport within two days either side. Each workout can satisfy one session. |
| [Google Calendar](#google-calendar) | Send timed workouts from all your plans to a separate Unified Fitness calendar. | One-way sync from today through 60 days ahead. Changes usually appear in about a minute. |
| Device imports | Connect Garmin or COROS once for automatic sync. Resolve ambiguous workouts in **Needs review**. | The Mac must be awake with the app running. File imports are still manual. |

For spreadsheet analysis, open [run CSV](http://127.0.0.1:5173/api/export/runs) or [lift CSV](http://127.0.0.1:5173/api/export/lifts) while the app is running locally. Google Sheets sync, a spreadsheet editor and a VO₂ max chart are still open work.

## Log and review an activity

[Log Activity](http://127.0.0.1:5173/activities/new) lists all 14 activities. Choose a sport to enter a completed session without starting a timer. On a phone, look for **+ Log Activity** at the top. On a larger screen, use the sidebar. The activity dropdown above the form lets you change sports. Leaving the page clears an unsaved manual entry.

For Rowing, Skiing, Hike/Ruck, Conditioning and Mobility, leave **Type** on **Any type** or pick a more specific name. The form remembers your last choice for that activity. Switching to or from SkiErg converts the distance already entered. For a Ruck, you can add **Weight carried (lb)** above zero and up to 500 lb, with one decimal place. Switching away from Ruck clears the weight. Mobility and Conditioning only need a time.

- [Workout → History](http://127.0.0.1:5173/workout?tab=history) combines every activity in date order. Select an activity or search by activity, type, exercise, workout, date or notes. Searching for either “Yoga” or “Mobility” finds a yoga session. Open a row for details, **Edit** or a confirmed delete. A strength workout shows the exercises and sets you saved. Use **Repeat** to start a fresh version. While the timer is active, you can browse past workouts and return to the current session without replacing it.
- [Progress → Trends](http://127.0.0.1:5173/progress) uses one timeframe for the cards, tables and charts. The default is **Last 12 Weeks**. Choose 4 or 12 weeks, 6 months (26 weeks), a year (52 weeks) or **All time**. Changing activities keeps your choice. Each period begins on your chosen week start and ends today in your local time. Future workouts and scheduled training never add to your totals.
  - **All time** starts with the first workout of the selected activity. Charts show at least four weeks and at most 260 weeks of history. A note appears if earlier workouts count toward totals but fall outside the chart. **Show plan ahead** can still display upcoming targets and sessions.
  - **Strength** shows the best lifts, estimated one-rep max and total volume within the period. The exercise filter applies only to weekly tonnage. Choose **All time** to see personal records or visit [PRs & Goals](http://127.0.0.1:5173/prs). Weekly targets count every strength workout, including unweighted sessions.
  - **By type** compares different types of training within an activity. **Plans** stays separate. For **Run**, swipe from **Weekly volume** to **Pace** to compare similar runs.
  - **Pace** starts on Easy when available, otherwise All runs. Pick a type and optionally exclude treadmill runs. Tap a week or use the arrow keys on the graph to see its runs. Open a row to edit it in History. Runs labeled Other only appear under Other and All runs.
  - Higher points mean faster running. Each week uses total time divided by total miles, through today. The Avg Pace card uses the same calculation across all runs in the selected timeframe. Dashed stretches span weeks without matching runs. Only the graph excludes paces outside 3:00–30:00 /mi and links to those entries for review.
  - The comparison starts at the first matching week and ends this week. It compares the first and last halves, rounded down to whole weeks and capped at four weeks per side. Each side needs at least two weeks and two runs. Differences under three seconds per mile read as “about the same.”
  - On **Bike**, swipe to **Speed** for total miles divided by total hours. On **Swim**, swipe to **Pace** for time per 100 yards or meters. The latest swim with distance and time sets the starting unit. Switch units to compare mixed pools on one scale. The list keeps each swim's original unit, with pace per 100 yards for legacy mile logs.
  - Bike and Swim use the same comparison windows as Run. Differences under 0.1 mph or one second per 100 count as about the same. Sessions missing distance or time stay in volume totals and have edit links below the graph.
- [PRs & Goals](http://127.0.0.1:5173/prs) shows open goals across ten activities. Choose an activity in **Records** to see personal bests and set a target. The earliest qualifying effort reaches the goal. Editing or deleting that effort recalculates it. Strength uses real sets at the requested reps or more. Enter 0 lb for a bodyweight rep goal.
- **Add a result** records a past race, split or lift without creating a workout. It affects records and goals only. Use **Results you added** to edit it later. Training totals, calendars, history and exports are unchanged.
- Distance records use the whole effort. The maximum shortfall is 1% (0.5% for Swim, Rowing and SkiErg) and the maximum overage is 6.5%. An older run more than 1% short may drop off the records list. SkiErg has separate benchmarks and rucks count toward both ruck and general hiking goals.
- Swim distance can be entered in meters, yards or miles. The app remembers the last swim’s unit and converts the number when you switch. Older swims and unfinished drafts keep miles. Imports use meters. Pace is per 100 m for meter swims and per 100 yd otherwise. Planned distances and combined totals stay in miles.

### Race history

[PRs → Race history](http://127.0.0.1:5173/prs?tab=races) shows runs logged as **Race** and other workouts marked **Race / competition**, newest first. Filter by activity or year. The year follows the logged workout date. If the calendar date differs, both dates appear.

Select the race name to open the workout. **Link event** lets you choose a calendar event for a race you already logged. **Edit result** lets you correct a finish or change the link. Saving or canceling takes you back to the same filters.

The finish and time goal appear side by side with the exact difference. The summary counts only linked races with both times. Finishing on or under the goal counts as meeting it. A written goal stays visible for your own review. Changes to a workout or its event goal update the comparison.

**Past events without results** lists older calendar events separately. Choose **Log race** there if you still need to record the workout. Standalone PRs entered with **Add a result** stay in **Goals & records** because they can also be splits or tests.

### Track & Jumps

Use **Log Activity → Track & Jumps** or **Workout → More** to record sprints, track times, jumps, reactive strength and peak power. Mark timing as Hand or Gates if known. Tap it again to clear it. Enter minutes and seconds separately from 400 m up. For a 52.30-second 400 m, enter 0 and 52.30. Enter vertical and approach jumps in inches and other jumps in feet and inches.

Add up to 100 attempts in a session. Duration is optional with at least one result. A repeat shows the earlier best and starts with empty attempts. The calendar marks the best attempt for each event. Turn on Track & Jumps in **Customize** to count results in At a glance or select an event in **Progress** to compare daily bests. Each event has its own records and goals. The 10 m fly is separate from the standing 10 m. The mile and longer belong under Run.

Plans support weekly sessions or minutes. Watch recordings stay in their original activity unless you choose Track & Jumps in import review. Add attempts afterward by editing the session. Only workouts count toward scheduled sessions and training totals. **PRs → Add a result** is for a standalone personal best.

### At a glance

Use **Customize** to choose the dashboard cards and charts for today and the previous six local dates. Running starts on Distance. Bike, Swim and Elliptical start on Time. Tap **Distance** or **Time** to switch the bars until you leave the page. The summary shows distance above time when available. A ride without distance still counts toward time and sessions. If only two of three rides include mileage, the chart reports **Distance in 2 of 3 sessions**. With no recorded distance, the summary shows time and the chart disables Distance.

For StairMaster, enter **Floors climbed** (1–9,999), **Steps climbed** (1–200,000), both or neither. These are independent readings. The summary prioritizes floors, then steps, then time. Tap any recorded stat to chart it. Optional distance still counts toward mileage targets. Progress and PRs show separate totals and records for the readings you enter. Repeats show the previous readings for reference and start blank. You can edit imported workouts to add the counts.

Rowing, Skiing and Hike/Ruck show distance and time. Rowing totals use meters. Skiing totals combine all types in miles, including SkiErg. Individual SkiErg sessions use meters. Enable these charts in **Customize**. Lifting shows volume. Conditioning, Sports, Mobility and Sauna show time. Only runs contribute to running mileage, longest run and average pace.

### Correct a saved workout

Select **Edit** on a recent activity, an expanded History row, a completed Calendar entry or a strength detail page. Change the saved fields and choose **Save changes**. For strength, use the arrows to reorder exercises or sets. The dashboard, calendar, trends and records refresh after the save. Opening an edit leaves the active timer and templates alone.

The editor asks before you discard unsaved changes. If another tab saves first, your draft stays open. Copy any changes you want to keep, then select **Reload session** and confirm to load the latest version. Editing an imported workout keeps the original source and duplicate checks. Changes stay in this log and do not sync back to the provider.

## Try an active workout

Open [Start workout](http://127.0.0.1:5173/workout) from the dashboard. The timer starts when you choose a quick start or confirm a template or previous workout.

- **Quick start** shows your first seven favorites in app order. Strength, Run, Bike, Swim, Rowing, StairMaster and Sports fill any remaining spots. Tap **More** to open or close the other choices. For a lift, name your workout, then add a familiar exercise or type a custom name. For a run, enter miles before saving. Other sports can be timed without a distance.
- **Use a template** to load planned sets, weights and reps. Create one under **Workout → New template**. Choose **Manage templates** to edit existing routines. See [scheduled strength templates](#scheduled-strength-templates) for reusing them in plans.
- **Repeat a workout** under **History**. Search by workout, exercise, date or notes. Strength repeats copy the saved sets with fresh checkboxes. For endurance, the earlier time and distance are shown as a reference. Enter the new distance yourself. Repeats keep the type and any weight carried. Rowing and SkiErg show average pace per 500 meters.

The **Previous** column shows the most recent saved sets for that exercise on or before the session’s start date. Exercise matching ignores case and extra spaces. A previous set can come from a different workout than the one you chose to repeat. Tap its numbers to copy them, or expand **Last** to read the whole exercise. Use 0 lb for bodyweight. Effort (RPE) is optional and ranges from 1 to 10.

Check each completed set. Only checked sets contribute to progress, volume and the saved workout. **Finish** pauses the clock for review. **Go back** restores the prior timer state. **Save workout** writes a new record and leaves the original template or session unchanged. Use **Log Activity** to add an earlier workout.

The browser saves a draft for the signed-in athlete as you edit. If your session expires, sign back into the same account to resume. Signing out or switching athletes removes the draft on this device. Return from the banner on another screen or reopen the same site in the same browser profile. A running timer includes time away. A paused timer stays paused. If saving fails, keep the draft and retry. Clearing site data removes the draft. A server connection is required to save to history.

### Say a set

During a strength workout, tap **Say a set**. Type or use your keyboard’s microphone. Check the exercise, row and numbers in the preview, then tap **Log set** or press Return. Use **Undo** to restore the original rows before changing another set or exercise. UFT reads the text on your device and never records audio.

| Try saying or typing | What it does |
| --- | --- |
| “bench 185 for 5 RPE 8”, “5 reps at 185”, “185 pounds 5 reps” or “185 x 5” | Fills the first unchecked set. The exercise and RPE are optional. |
| “3 sets of 5 at 185” or “3 by 5 at 185” | Checks three sets. You can log up to ten at once. |
| “pull-ups bodyweight 12 reps” or “bodyweight for 12” | Logs 12 reps at 0 lb. |
| “8 reps”, “done” or “same again” | Uses the row’s weight, checks its existing numbers, or repeats the last set’s weight and reps. |

You can use number words like “one eighty five” or “fifty two point five”. Without a name, start on the last exercise you checked or the first one in the workout. Pick a match if there are several. Confirm a new exercise with **Add and log**. Use pounds and include the weight for “5 x 5”. If the app can’t tell which number is which, your text stays available to correct.

## Settings and profile

Open [Settings](http://127.0.0.1:5173/settings) from the sidebar or use the gear above the dashboard on a phone. Each section has its own link.

| Section | What it controls | Where it is saved |
| --- | --- | --- |
| [Dashboard](http://127.0.0.1:5173/settings) | Choose one or more activities for **At a glance**. The dashboard’s **Customize** button opens the same choices in place. | Select **Save changes** to update the training profile. |
| [Calendar](http://127.0.0.1:5173/settings/calendar) | Start weeks on Monday (default), Sunday or Saturday. Calendar, scheduling, Copy week, Progress, weekly targets, follower summaries and Training buddy all use that day. Changing it regroups past totals without moving any workouts. A link opens Google Calendar setup. | Saves immediately to your account across devices. |
| [Appearance](http://127.0.0.1:5173/settings/appearance) | **Dark** is the default. **Light** uses a light background and **System** follows the device, including changes while the app is open. | The current browser remembers changes immediately. |
| [Notifications](http://127.0.0.1:5173/settings/notifications) | Choose workout reminders, activity import alerts and weekly summaries for future mobile support. All start off. No alerts are sent or scheduled. | Select **Save preferences** to update the training profile. |
| [Connected apps](http://127.0.0.1:5173/settings/connected-apps) | Send scheduled sessions to Google Calendar, review Garmin or COROS activities, choose files, or import 30, 60 or 90 days of Strava runs. | Google, Garmin and COROS connections persist across browsers and restarts. Strava uses server credentials and a database connection record. |

In Dashboard settings, **Reset to defaults** selects running and lifting. **Discard changes** restores the saved selection. In the matching dashboard dialog, **Cancel** leaves the saved selection alone.

Choose from 14 activities. Each [At a glance](#at-a-glance) chart offers the stats for that activity. Charts cover today and the six previous local dates. Swipe, use the arrows or select a dot to change charts. The summary uses the same seven dates. The workout count and recent activity include every sport. **Progress → Trends** offers four weeks, twelve weeks, six months and one year.

Open [Profile](http://127.0.0.1:5173/profile) to add a display name, set favorites and adjust your training goals. The dashboard greets you by first name and the profile button shows your initials. Choose **Use profile favorites** in Settings to copy your favorites into the dashboard. You can change either list independently afterward. Profile settings are private to your account. Theme choice stays with the browser.

### Count down to a race

Choose **Add event** in [Calendar](http://127.0.0.1:5173/calendar) or open a day to use that date. An event can be months away. Enter a name and date, choose an activity or leave **Multi-sport or other** selected, and use **More details** for start time, location or notes. Open the event to edit or delete it. Past events stay on the calendar.

Add a distance, goal time or short written goal where the activity supports it. Use a preset or enter a custom distance in miles, kilometers, meters or yards. The dialog and day panel show the pace or speed needed for a timed distance. Event goals stay private and appear with linked results in Race history. They never create a separate PR goal. Use **Add a goal** on an upcoming event's day panel to fill in a goal later.

The month grid counts down under each upcoming race. **Upcoming events** on Calendar and **Next event** below **At a glance** combine private events with planned competitions from personal and shared plans. The earliest date and start time appear first. Expand the list to see more or open a race to jump to its day. The dashboard keeps today's races in **Today** and looks ahead to tomorrow and beyond for **Next event**.

Scheduled races show the plan name. A calendar event with the same date, name and compatible sport takes precedence over its scheduled copy. A linked result removes both from the upcoming list. Ordinary training, completed or skipped sessions and ended plans stay out of the list.

In **Schedule**, a red flag appears automatically when an event enters the editing window. Moving or deleting the event updates the flag. **Add to plan** creates a separate race session in your draft and adds it to the week's planned totals. Press **Save day** to keep it. Later event changes leave that session alone. The session includes the name, activity, start time and supported distance. Only personal plans without followers get the goal time as rounded-up minutes. Written goals, event locations and event notes stay private. Sharing a plan shares the sessions you add.

The dashboard shows the next event. Events and goals count down in whole weeks from 14 days out, then in days. The dashboard offers **Create a plan** for the first eligible race at least 14 days away when you have no active personal or shared plan. An upcoming plan in either category covers a race if it starts by race day and ends no more than seven days before the race or any time after. Covered races get no prompt. **Not now** dismisses just that event across devices, until its date changes.

You can still start a plan on the event’s calendar day panel when no personal plan covers it, or choose **Training for an event?** in a new plan. **Add to calendar** on a plan with a named future target lets you confirm the event first. The dates are independent. Moving one leaves the other in place. Events are private, but a name you copy into a plan is visible to anyone you share that plan with.

### Compare a finish with your goal

- In **Log Activity** or the timed workout's **Finish** screen, select **Race** for runs or check **Race / competition** for another activity. Use **Link calendar event** to choose the race. Compatible events closest to the workout date appear first. You can choose a different day.
- On the calendar, open today's event or a past event and select **Log race**. **Log planned race** also opens a matching scheduled competition so the same workout can complete the plan session. Enter your actual time and distance.
- Already recorded it on your watch? Use **Link existing workout** on the event to review a same-day workout and save it as a race. For other dates, edit the workout in **History** and choose the event there.

The calendar, workout history and race-day dashboard show the saved result. The difference compares elapsed time with your current goal time. Pace or speed uses the distance you logged. A written goal remains visible for your own assessment. Linking a workout keeps event details private and adds no extra miles, minutes or PR goals.

Each event takes one workout. **Edit result** lets you correct the workout, change the event, or select **No event linked** and save. Unlinking preserves both entries. Deleting one keeps the other. Turning off race status or switching to an incompatible activity removes the link.

### Active, Upcoming and Past plans

Open [Progress → Plans](http://127.0.0.1:5173/progress?tab=plans). The dropdown shows how many plans are **Active**, **Upcoming** or **Past**. Choose **Up next** to open the next schedule. A plan starts automatically on its first local day and becomes **Completed** the day after its last day.

You can train from **one personal plan and one shared plan** on any date. Turn on **This plan is for a group** when you write a club plan. It uses the same shared spot as a plan you join. Sending a link to your personal plan keeps it personal for you and makes it shared for your friend.

- Choose **New Plan** to schedule ahead. The suggested start is the day after the last plan of that kind. You can pick another date, leave a gap or accept the next available start if dates overlap.
- Under **Upcoming → More → Move start date**, review the new dates before saving. Sessions, rest days and any event date move together. A plan with completed or skipped sessions stays put.
- Under **Active → More → End plan**, confirm to free today for a different plan. The unused schedule leaves Today and Calendar. **Past** keeps results, phases and notes and labels the plan **Ended early**. You can **Reopen** through its original last day if the dates are free. A workout already underway can still be saved and linked.
- If you already had several plans running, all stay on Today and Calendar until you choose. Select the personal plan to keep, then decide which others to end or mark for a group before pressing **Save**. For overlapping shared plans, end one you made or leave one you joined. Dismissing the reminder leaves the schedules unchanged.

### Repeat a plan

Open [Progress → Plans → Past](http://127.0.0.1:5173/progress?tab=plans&view=past) and choose **Repeat**. For an active or upcoming plan, choose **More → Repeat plan**. You can also start with **New Plan → My plans** and choose any personal or group plan you own. If you're following someone else's plan, use **Sharing & leaving** to leave and keep a copy first.

The suggested start keeps the original weekdays after your other plans of that kind. Change the start to shift every workout and rest day together. Choose **Training for an event?** to finish on race day. If the full schedule won't fit, pick another plan or switch to **Custom builder** with that event filled in. **Create plan** opens the new plan immediately in Active or Upcoming.

- The full planned length, focus, phases, weekly targets, phase notes, schedule settings, workouts and rest days carry over. This includes skipped workouts and the unused weeks of a plan you ended early. Existing strength templates stay linked. A workout whose template was deleted carries over without its exercises.
- **Copy plan notes** starts off. Choose it to include your overall notes. A goal without a target date carries over. A dated race name starts blank so you can enter this season's event.
- Results, skip reasons, unscheduled activity, followers and invite links stay separate. Each planned workout starts fresh. You can edit, share or delete either plan independently. Deleting a plan leaves logged workouts in History.

The full schedule shows in Calendar. Workouts beyond your editing window become editable as it advances. Today shows **Rest day** on free days through the last scheduled workout or marked rest day. After that, the saved programming window determines when to schedule more.

### Share a plan with friends

On **Progress → Plans**, choose **Share** on one of your own plans with a start date that hasn't ended. Set your display name and choose **Create link**. Copy it or use the device's share sheet. Friends need an account on the same server. A link made on localhost, a home network or Tailscale only works for people who can reach that address. The current private installation does not provide public hosting, email verification or password reset.

Open a link to preview up to seven upcoming sessions. Pick **Share my progress** or **Keep it private** and choose **Join plan**. The plan appears in Today, Calendar and Plans. Use **Sharing & leaving** to change consent or leave. Turning sharing on covers the plan's sessions since the join date. From a plan you created, select the follower count to see a weekly summary using your own week start.

| Viewer | Visible information |
| --- | --- |
| Signed-in person with a working link | Creator display name, plan and event names, dates and length, upcoming session IDs, dates, times, titles, sport, programmed duration, distance and session notes. The preview also indicates capacity and your own membership. |
| Friend who joins | The preview information plus plan focus and template type, phases and their notes, rest days, schedule details and sport settings from joining onward. Strength templates include names, exercises in order, sets and reps. Each friend gets a personal template when first scheduled. Later edits and weights are private. |
| Creator with consent | Friend's display name and each session's ID, planned date, title, sport and completion status since joining. There are no actual workout measurements, logged dates, skip reasons, email addresses or other profile data. |
| Creator without consent | Display name and **Progress private**. No sessions or counts. |

The creator's plan notes, weekly targets, results and lifting weights stay private. Other followers aren't listed to friends. Put only information for the group into names and session or phase notes.

Changes apply when the creator saves. Reload the plan to see them. Moving, ending or reopening the plan updates followers' schedules too. Copies keep past sessions and rest days, plus any session you completed or skipped. If a change creates a conflict, the follower sees both plans and chooses which to keep. The creator cannot see the friend's other plans. An ended plan's link stops working until it reopens. Turning off a link prevents new joins.

Removing a follower or deleting the original leaves the friend a personal copy. A friend who leaves can keep that copy or remove it. If its dates overlap another personal plan, the copy goes to **Past**. Logged workouts and personal templates remain either way.

### Scheduled strength templates

In the plan builder, choosing Strength opens **Choose a workout**. Search by exercise or template name. You can create a template here without leaving the plan, or close the picker to schedule a plain strength session. Choosing a template supplies a default session name. A name you type stays yours. Duplicate and Copy week keep the selection.

Expand the exercise count on a planned session in Today, Calendar or Plans to see the sets, reps and weights, including on future dates. You can start a workout on the scheduled date or later. The schedule references the latest template. Editing it updates upcoming exercises. Renaming it preserves the scheduled title. Deleting it leaves the date, title and notes in place. Choose another workout or start empty. Workouts already started or logged keep their own sets.

## Training buddy

The dashboard shows up to two tips below Today and Done today. **Why?** explains the numbers and links to the relevant study. **Not now** makes room for the next tip, with six seconds to undo. Schedule tips stay hidden for that session, race or week. The other tips stay hidden for 28 days. Turn them off in **Profile → Training buddy → Show training tips**. Each account has separate choices in this browser. If storage is unavailable, choices last for the visit.

The rules run in your browser using up to 35 days of logged workouts, your schedule, events and profile preferences. They never read workout notes or your written goal, call an AI service or change your training. Study links open in a new tab only when you follow them.

| Tip | When it appears | Source |
| --- | --- | --- |
| Unfinished sessions | At least one session from the previous seven days is still open. Review starts on the oldest date. | Schedule |
| Longer run | In the next seven days including today, a non-race run exceeds the longest of at least four runs in its preceding 30 days by more than 10%. | [How much running is too much? (2025)](https://pmc.ncbi.nlm.nih.gov/articles/PMC12421110) |
| Race week mileage | The next race is a run of at least 10 km in 1–14 days. Logged miles and remaining planned miles in the preceding week exceed 80% of the earlier four-week average. Missing planned distances suppress this tip. | [Effects of tapering on performance in endurance athletes (2023)](https://doi.org/10.1371/journal.pone.0282838) |
| Sessions close together | With Power or Speed selected, lifting and a run, ride, swim or row on the same day have less than three hours between them. Requires both start times and the first duration. Competitions are excluded. | [Compatibility of concurrent aerobic and strength training (2022)](https://doi.org/10.1007/s40279-021-01587-7) |
| Mix of runs | Running, Hybrid or an Endurance focus. At least eight typed runs cover at least 80% of recent running time, and Tempo, Interval and Race exceed half of typed time. | [Training intensity distribution in endurance athletes (2025)](https://doi.org/10.1007/s40279-024-02149-3) |
| Strength work | Running or Hybrid with at least eight recent runs, no recent lift and no strength work scheduled from today onward. | [Strength training and running economy (2024)](https://doi.org/10.1007/s40279-023-01978-y) |
| Training days | The next week exceeds the preferred days per week. A day with only Mobility or Sauna does not count. | Profile and schedule |
| Plan match | Non-default training preferences, a positive pre-built match, no active or upcoming plan and no race plan offer. Opens the selected plan for review without saving. | Profile and plan menu |

Recent training covers the 28 days ending today. History-based tips require workouts in at least three of the four seven-day blocks. The app counts matching sessions across personal and joined plans once. Minimum activity counts, the 80% comparisons and the more-than-half threshold are product choices. These tips cannot predict injuries or determine an individual training prescription.

## Build a training plan

1. Open [Progress → Plans](http://127.0.0.1:5173/progress?tab=plans) and choose **New Plan**. Enter a name, focus, start and target date. Both dates count. Seven days make one week, and an eighth day starts week two. Without a target, enter a duration from 1 to 104 weeks.
2. Choose sports under **Goal** or select **Skip for now**. The defaults follow your focus and profile. Open **Phases & volume** to name your phases and set their end weeks. **Add phase** splits a phase. For plans of four weeks or more, **Use four phases** divides the outline into Base, Build, Peak and Taper.
3. Enter weekly estimates by sport or use **Quick fill**. A start of 15 miles and peak of 30 miles gives 15, 22.5, 30 and 18 miles per week across those four phases. Taper uses 60% of peak. A single regular phase takes the start value. Edit any estimate or leave it blank. Rowing, Conditioning and Mobility targets use minutes or sessions. Skiing and Hike/Ruck also support miles. Targets cover the whole activity.
4. Choose **Schedule sessions**. Program one day, one to four weeks, or one calendar month at a time. The window starts today or on the plan start, whichever is later. It stops at the target. A month starting December 16 runs through January 15. When the corresponding date is missing, the window stops on the last day of the next month.
5. Select a date in the schedule grid. Choose **Add session** below the day’s sessions to add one more on that date. For Strength, choose an existing workout, **New template** or **No template**. The **Workout** button lets you change that choice. Enter a start time, minutes, optional miles and notes as needed. A session’s optional type carries into **Start workout** and **Log as done**. Changing the type updates the default session name until you give it your own name. For Sports, choose a specific sport and Practice or Game, or leave them open until you log. You can link a different sport if plans change. For a run, choose the run type and optionally **Treadmill** and an incline. The default name follows the run type until you edit it. Check **Race / competition** for a race or meet in any sport.
6. Use the **Duplicate** icon beside the session name to copy the session, then change the focused date to move it. You can also copy a completed or skipped session. The original keeps its result. **Copy from outside this window** sends the copy to the selected day. Changing days or steps keeps your draft open without saving.
7. On an empty date, choose **Mark as rest day**. A moon appears and the date stays selected. Mark several dates before saving, or choose **Remove rest day** to reopen a date. Adding, moving, duplicating, copying or scanning a session onto that date clears its mark. Deleting the session later leaves the day open. Rest days stay out of session totals, charts and the main Calendar.
8. Choose **Save day** to save the whole plan, including rest days, goals, targets and edits on other dates. The first save can contain just a rest day. You move to the next date without sessions or a rest mark. Saving an empty day leaves it unmarked. If no later date is open, you stay on the selected day.
9. To repeat a week, select any day in it and choose **Copy week**. To repeat last week, open **Copy from outside this window** and choose its week button. Pick a destination and compare each week’s current totals with the totals after copying. The first line combines the miles across all sports and copies. The source week needs at least one session. **Add alongside existing sessions** copies rest marks onto empty dates only. **Replace planned sessions** replaces planned sessions and rest marks in each week that receives a session, including on days the source leaves empty. Completed and skipped sessions stay in place. All copies start as planned on the same weekday. Review any dates left out, confirm **Copy week**, then choose **Save day** to keep all the copies and continue scheduling.
10. Choose **Finish Scheduling** to save any remaining edits and return to Plans. If you leave another way, the builder asks before discarding changes made since your last save. Saved days stay in the plan. Reopen **Schedule** to add workouts or **Edit plan** to change volume. Pre-built plans skip Schedule and use **Create plan**.
11. Open a date on [Calendar](http://127.0.0.1:5173/calendar) or expand the plan in **Progress → Plans**. Dashed entries are still planned. For a session scheduled today or earlier, choose how to record the result.

- **Start workout** opens the timer preview with the session title and targets. Run type, treadmill and incline carry over. A competition run starts as **Race**. You can change these settings before saving. For a scheduled strength template, review the exercises and weights. Switching templates here or choosing **Start without a template** affects this workout alone. The timer records the day you start. Refreshing the browser keeps the plan and session IDs in the draft.
- **Log as done** presets the sport and scheduled date. A scheduled strength template fills in the exercise list and sets once. Adjust them to match your workout. Enter the actual numbers and adjust the date if necessary. Saving a timed or manual workout also links it to the plan.
- **Link existing** attaches a workout already in History, including an imported entry. Choose one of the same sport logged within two days before or after the scheduled date, through today. If a workout saves but linking fails, check History before trying to link it again.
- **Skip** accepts an optional reason. **Undo skip** and **Unlink workout** return a session to planned. Removing a scheduled session leaves the workout in History. Deleting a linked workout restores the planned session.

A check mark shows a completed session. **Planned 5 mi · 45 min · Did 5.2 mi in 44:10** contributes one 5.2-mile run lasting 44:10. If the days differ, the result appears alongside the target and counts on the actual workout date. Planned and skipped sessions contribute nothing to training totals or records.

### Compare targets with training

In **Schedule**, select a date to see **This week** change as you edit. Two runs of 5 and 10 miles show **15 / 30 mi** against a 30-mile target. A ride with a distance but no bike target shows its miles with **No target set**. Choose **Phases & volume** to change targets. A week that spans phases uses the phase containing Thursday. Choose **Save day** to keep scheduling or **Finish Scheduling** to save and return to Plans.

In **Progress → Trends**, green shows logged volume and the dashed grey line shows the weekly plan target. The dotted blue running line shows your projected total. For other sports, striped blue bars show remaining work above completed training. Hover or tap a week to see the breakdown. The current week shows **Completed**, **Remaining**, **Projected** and **Target** in the popup and below the graph. Past weeks show **Actual**. Future weeks and the legend use **Scheduled**. Turn off **Show plan ahead** to hide future weeks while keeping this week's projection.

Only planned sessions for the selected sport dated today or later count toward **Remaining** this week or **Scheduled** in future weeks. Complete, skip or link them to update the chart. With 12 miles logged and 15 still scheduled, your projection is 27 miles, or 90% of a 30-mile target. Future weeks use scheduled work alone. A missing distance or duration means the displayed total includes only known values. Logged totals and records still count only completed workouts.

Trends follows personal plans across the displayed weeks, keeping previous targets and showing the next plan with **Show plan ahead**. In a week that spans two plans, the plan covering more days sets the target and both contribute scheduled sessions. When no personal plan in range has targets or remaining sessions for that sport, Trends uses shared plans, preferring one you wrote. The most recent edit breaks ties between overlapping plans. Each unit gets its own chart. Lifting tonnage remains available separately. Click the pencil beside an editable phase to adjust a target or clear a value to remove it.

### Review a document

In the custom builder, **Scan plan** accepts pasted text, plain text files, CSV, TSV, Markdown, PDF, JPG, PNG and WebP. Use printed English, up to 12 MB, 15 PDF pages and 50,000 characters. Text extraction and optical character recognition run locally in the browser. Only approved fields go into the draft. The document itself stays on the device.

Use one workout per line, for example `2027-03-01 07:30 Easy run 30 min`. For a weekly schedule, provide the first day of week one. Check the text, dates, duration and selected sessions before choosing **Use in custom plan**. Complex tables, handwriting, intervals and lines with multiple activities can need manual corrections. Only dates within the programming window become scheduled sessions.

Plan checks compare detected activities and the busiest seven days with your profile. These are transparent rules and prompts for review. There is no model training, medical assessment or automatic load adjustment.

### Workout pages and graphs

Tap a workout from Dashboard, Calendar, History, Progress or PRs. Back returns to your previous screen. From a direct link, Back takes you to History. The main stats always use your logged numbers, even after edits. More stats shows additional readings when available.

Drag across heart rate or pace to read both at once. Use the left and right arrow keys for individual readings. Switch between time and distance, open More graphs for cadence, elevation and power, or select a lap to highlight it. Pauses leave gaps. The dashed average and smoothed pace line use the recording, which can differ from an edited log. Single-lap activities can show calculated splits by mile, five miles for cycling or 500 m for rowing.

- After Garmin sync, UFT tries up to five missing recordings from the last seven days, newest first, with up to three automatic attempts per workout. Open an older or missed workout to request its file.
- Opening a COROS workout downloads the file if needed. When sync already read a FIT file, it keeps the recording. Page requests can bring the running total to 40 files per 24 hours. Automatic sync stops at 20.
- Saved recordings remain available after disconnect or key expiry. A workout logged by hand can use **Add activity file**. If an imported workout has a start marker, choose a file that starts within five seconds. Otherwise match the date and sport, with duration within two minutes or 10%, whichever is greater. Strava runs use their existing summary only.
- The athlete's account stores stats, laps or splits and up to 2,000 chart points for elapsed time, distance, heart rate, speed, cadence, elevation and power. The app discards GPS positions and the original file. Shared plans never include recordings. Deleting the workout removes its recording.

#### What this looks like

Open a recorded run, ride or row to see what the app found. Select a numbered repeat to highlight it across the graphs. Steady efforts can show heart rate drift with the two halves side by side. Rides need measured power for drift. Hilly routes, stops and unreliable heart rate can limit comparisons.

In [Profile](http://127.0.0.1:5173/profile?focus=heart-rate), you can enter a **Max heart rate** of 120–230 bpm. **Use** copies the highest reliable ten-second reading from the past 12 months. Check it and save your preferences. Without a maximum, you can still see repeats and drift. Saving a different maximum rechecks eligible runs.

- A watch run imported as Other can become Interval, Tempo, Easy or Long Run. **Change** lets you correct it. The app preserves manual entries, planned sessions, linked races, Trail and any type you chose. When it suggests a different type, select **Use** or **Keep** to decide for that run.
- The [rules and limits](lib/devices/src/detection.ts) are product choices. The app analyzes the full recording before reducing it for the graph. Opening an older workout uses the readings already saved. The result and rule version stay with the private recording. A rules update can refresh the summary without changing the logged type.

### Import from Garmin or COROS

Open [Settings → Connected apps](http://localhost:5173/settings/connected-apps) on the Mac. A connection belongs to your account and still works after signing out, switching browsers or restarting the API.

1. For Garmin, open the Personal API Key page in Garmin Connect Web. Create a key for your own non-commercial use, choose an expiration and enter the key in **Garmin Connect** in this app. The [Garmin FAQ](https://developer.garmin.com/gc-developer-program/personal/personal-faq/) explains the expiration choices. One year is the longest. Garmin emails a reminder about a week before expiry.
2. For COROS, use **Connect COROS** at `http://localhost:5173` on the Mac. Complete [COROS authorization](https://support.coros.com/hc/en-us/articles/53181619102996-Build-on-COROS-MCP) in the same browser. Your phone can then use the connection. Automatic imports reserve up to 20 FIT downloads per rolling 24 hours when [activity summaries](https://github.com/coroslab/COROS-MCP/blob/main/docs/en/tools.md) are incomplete. When a day has more than ten activities with neither usable IDs nor summary timestamps, the COROS FIT fallback can return only ten files for that date. Import any missing files by hand.
3. Automatic sync starts when you connect. For older workouts, **Review activities** shows up to 10 recent workouts from the last seven days. Choose which ones to save. File imports are also available without a connection.

The watch must sync to its own phone app first. Keep the Mac awake and the training app running. It checks about every 15 minutes and catches up after sleep, looking back up to 30 days. Opening the app and **Sync now** can trigger an earlier check, at most once every two minutes per connection. A provider error delays the next attempt.

Recognized workouts save automatically. **Needs review** holds unknown sports, runs missing distance and possible duplicates. Choose the activity or enter missing miles, then add or dismiss. If you log a matching workout after a watch import, both entries stay until you choose **Keep both** or confirm **Remove watch copy**. A single matching open plan session and a single unlinked workout on the same date can link automatically. Strength stays manual because watches supply no sets.

**Disconnect** removes the encrypted credentials and asks COROS to revoke access. It keeps workouts and import receipts. Sync preserves your edits and deletions. Reconnecting after disconnect starts a fresh window. Renewing an expired connection keeps its previous window.

**Server configuration.** The server encrypts credentials with AES-256-GCM and binds them to the account and provider. In local development it creates a private `0600` key file at `~/.config/unified-fitness/credential-key` when needed. In production set `UFT_CREDENTIAL_KEY` to 32 random bytes encoded as base64, generated once with `openssl rand -base64 32`. Keep that key private, stable and separate from database backups. Losing it requires reconnecting devices. Workouts are unaffected.

- **Files** require only your training log account. Choose up to 25 unzipped FIT, TCX or GPX files at a time, each up to 16 MB and 100 activities. The browser reads files locally and saves selected workouts. FIT and TCX can include graphs. If adding graphs fails, the workout stays in the log. GPX provides only a summary with distance estimated from track points.

The default local origins are `http://127.0.0.1:5173` and `http://localhost:5173`. Set `UFT_APP_ORIGIN` to one exact trusted origin without a trailing slash for another port or an HTTPS deployment. The COROS callback path is `/api/devices/coros/callback`.

## Google Calendar

In [Settings → Connected apps](http://localhost:5173/settings/connected-apps#google-calendar), choose **Connect Google Calendar**. With the Mac installation, connect on the Mac at localhost, even if you normally use Tailscale. After that you can use the connection on your phone. On a hosted HTTPS installation you can connect from either device.

The app asks only for [permission to manage calendars it creates](https://developers.google.com/workspace/calendar/api/auth) (`calendar.app.created`). Look for **Unified Fitness** in Google Calendar. Set its color and notifications there, or hide the calendar. Your other calendars are outside this permission.

- Add a **Start time** to any planned session from today through 60 days ahead. This includes upcoming plans, shared plans and races scheduled in a plan. The card links to plans missing times. Only the creator can add times to a shared plan.
- Each busy event includes the title, date, time, time zone, planned duration (one hour when blank), activity, applicable run and distance details, plan name and session notes. Leave private details out of those notes. No guests or invitations are added. Workout results, heart rate, exercise lists, skip reasons and standalone **Add event** races stay in the app.
- The app checks the schedule about once a minute and when the server starts. Completing a workout keeps the event. Clearing its time, skipping it, removing it or ending or leaving its plan removes affected upcoming events. Past events stay in Google. Changes made in Google stay there until the session changes in the app. Google edits never change your plan.
- The connected time zone determines today and the start times. When traveling, leave it alone to keep the same schedule. Choose **Use … time** to move upcoming events to the same local clock time in another zone.
- Keep the Mac awake with the app running for new changes to reach Google. Already synced events stay visible while the Mac sleeps. After moving to a host, stop running the Mac copy so only one installation writes to Google.
- **Disconnect** defaults to deleting the entire Unified Fitness calendar, including past entries and anything you added there. **Keep it as it is** leaves the calendar in Google and saves its ID and event references for a future reconnect. Both choices erase the local tokens and request revocation. If Google was unreachable, check for a leftover calendar and review access in your Google Account.

### First-time Google setup

1. Sign in with the Google account you will use for training. Open [Personal mode setup](https://console.cloud.google.com/auth/overview/personal), create the app and choose **Web application** as the client type. Give it a recognizable name such as Unified Fitness. Save the client ID and the secret privately when shown. [Google shows the secret only once](https://support.google.com/cloud/answer/15549257).
2. Under **Google Auth Platform → Clients**, select the web client. Under **Authorized redirect URIs**, add both lines below as separate addresses and save. If hosted, also add your full HTTPS address ending in `/api/google-calendar/callback`. Use the same domain as the app. [Each address must match exactly](https://developers.google.com/identity/protocols/oauth2/web-server#uri-validation).

   ```text
   http://localhost:5173/api/google-calendar/callback
   http://127.0.0.1:5173/api/google-calendar/callback
   ```

3. In that same project, open [APIs & Services → Library](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com), choose **Google Calendar API** and click **Enable**. [Google's steps for enabling APIs](https://developers.google.com/workspace/guides/enable-apis) show where to find the library. Stay on the [standard tier](https://developers.google.com/workspace/calendar/api/guides/quotas). No billing account is needed.
4. Put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the server environment. Never paste either into chat or commit them to Git. With the Desktop launcher, save them in the ignored `.env` file in `Unified-Fitness-Training-App/`, one `NAME=value` per line. Stop the running server and double-click **Start Fitness App.command**. For a manual launch, export the variables before starting the server.
5. On a host, use private environment settings, set `UFT_APP_ORIGIN` to the exact HTTPS origin without a trailing slash and set the existing `UFT_CREDENTIAL_KEY` described above. Preserve the key when moving an existing database. The API encrypts tokens in `calendar_connections` with the same per-account and provider protection as watch credentials. The Mac creates a private local key automatically. Restart the server and connect from **Settings → Connected apps**.

[Personal mode](https://support.google.com/cloud/answer/15549945) works only for the Google account that created the client. It requires no Google review and cannot be converted to External. To support other accounts, create a new project and External client, check the scope classification in **Google Auth Platform → Data Access**, complete any required Google review and have everyone reconnect. Avoid External **Testing** for routine training. Its calendar grants expire after seven days.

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

### Open on your phone

#### Use it anywhere with Tailscale (recommended)

**One-time setup.** Install [Tailscale](https://tailscale.com/download) on your Mac and phone, sign in with the same account and switch it on in both places. In the [DNS settings](https://login.tailscale.com/admin/dns), enable **MagicDNS** and **HTTPS Certificates**. If you see the Serve setup screen, uncheck **Tailscale Funnel** before enabling HTTPS. [Certificate records](https://tailscale.com/docs/how-to/set-up-https-certificates) publicly list the Mac’s full `.ts.net` name. [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve) restricts access to devices allowed by your private network’s rules. UFT still requires its own sign-in.

**Start on the Mac.** Stop any earlier app server with **Ctrl+C**. If you have **Start Fitness App.command** on your Desktop, double-click it. It checks PostgreSQL and loads your database settings. Otherwise, from the app folder with PostgreSQL running and `DATABASE_URL` set, run one command. If your settings are in a local `.env` file, load them first with `set -a; source .env; set +a`.

```sh
pnpm dev:tailscale
```

1. Open the printed `https://…ts.net` address in Safari or scan the QR code if shown. The first connection can take about 30 seconds while Tailscale gets the certificate.
2. Sign in and choose [Share → Add to Home Screen](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios). Turn on **Open as Web App** if shown, then tap **Add**. Open **UFT** from your Home Screen. On Android or desktop Chrome, use **Install app**.
3. Switch the phone to cellular with Tailscale still on. Try logging and editing a workout. Start future workouts from the installed app so you can resume drafts in the same place. A draft stays in the browser or app at the address where you started it.
4. Keep the Mac online, awake and the Terminal window open. Leave the lid open. To prevent idle sleep while the app runs, you can start it with `caffeinate -i pnpm dev:tailscale`. Press **Ctrl+C** in Terminal to stop both servers and remove the Serve route created for this run. Existing routes are preserved.

**Troubleshooting**

- Run `pnpm dev:tailscale --check` to check the Mac’s connection and see the expected address without starting anything. If prompted, follow the setup link, leave Funnel unchecked and run the start command again.
- If the address won’t open, check whether Tailscale is switched off on the phone, the Mac is asleep or the Terminal window has closed.
- If the page loads but sign-in fails, an old address may conflict with the allowed origin. Stop with **Ctrl+C**, clear any old `UFT_APP_ORIGIN` setting, rerun `pnpm dev:tailscale` and use the exact printed URL.
- If the page is blank after an update, pull to refresh or reopen UFT.

#### Same Wi-Fi fallback

Connect both devices to the same trusted Wi-Fi. With PostgreSQL running and `DATABASE_URL` set, stop any earlier server and run `pnpm dev:phone`. Open the **Network** address printed by Vite on your phone. If prompted, allow Node on private networks only. Check that the Wi-Fi lets devices reach each other. This mode uses unencrypted HTTP, so use test credentials and sample workouts. To change the web port, use `PORT=5200 pnpm dev:phone`. Stop with **Ctrl+C**.

Regular `pnpm dev` stays on the computer. Both phone modes forward `/api` to Express on `127.0.0.1:8080`. Connect **Strava and COROS** from the computer at [localhost](http://localhost:5173/settings/connected-apps) so their authorization callbacks work.

### Upgrading an existing log

Stop the app, back up the database and set `DATABASE_URL` to the existing log. Run only the missing migrations in order from the app directory.

- At 0007, run [0008](lib/db/migrations/0008_competition_flag.sql) first.
- At 0008, apply [0009](lib/db/migrations/0009_sports_activities.sql) to add the three optional Sports fields.
- At 0009, apply [0010](lib/db/migrations/0010_stair_climbing.sql) to add optional floors and steps.

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0010_stair_climbing.sql
```

- At 0010, apply [0011](lib/db/migrations/0011_cross_training.sql). This adds optional activity type details and carried weight, and increases distance precision to five decimal places. Existing distances keep their values.

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0011_cross_training.sql
```

- At 0011, apply [0012](lib/db/migrations/0012_device_sync.sql). This creates per-athlete watch connections, import receipts and COROS download reservations. Reconnect any temporary connections once after upgrading.

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0012_device_sync.sql
```

- At 0012, apply [0013](lib/db/migrations/0013_goals.sql). This adds athlete goals and hand-entered results, plus an optional unit on swims. It leaves existing workouts unchanged.

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0013_goals.sql
```

- At 0013, apply [0014](lib/db/migrations/0014_plan_sharing.sql). This adds revocable links, follow relationships and mappings to each follower’s own strength templates.

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0014_plan_sharing.sql
```

- At 0014, **apply [0015](lib/db/migrations/0015_track_results.sql) before starting this version**. This links ordered Track & Jumps attempts to logged sessions. Existing hand-entered bests and goals stay unchanged.

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0015_track_results.sql
```

- At 0015, **apply [0016_plan_lifecycle.sql](lib/db/migrations/0016_plan_lifecycle.sql) before running the new version**. This adds the optional end date and group setting. It leaves existing schedules, including overlaps, and logged workouts in place. It is safe to run twice.

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0016_plan_lifecycle.sql
```

- At 0016, **apply [0017_events.sql](lib/db/migrations/0017_events.sql) before running this version**. It adds the private events table and an index by athlete. It is safe to run twice.

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0017_events.sql
```

- At 0017, **apply [0018_event_goals.sql](lib/db/migrations/0018_event_goals.sql) before starting the new version**. It adds optional distance and goal fields to private events. Existing events keep their details. The migration is safe to run twice.

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0018_event_goals.sql
```

- At 0018, **apply [0019_event_results.sql](lib/db/migrations/0019_event_results.sql) before starting the new version**. It adds a table linking events to logged results. It is safe to run twice and leaves existing workouts and events unlinked.

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0019_event_results.sql
```

- At 0019, **apply [0020_workout_recordings.sql](lib/db/migrations/0020_workout_recordings.sql) before starting the new version**. It adds private workout recordings, automatic download attempt counts and a separate cooldown for watch files. It is safe to run twice.

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0020_workout_recordings.sql
```

- At 0020, **apply [0021_workout_detection.sql](lib/db/migrations/0021_workout_detection.sql) before starting the new version**. It adds optional max heart rate, recording analysis and the source of a run’s type. It marks only verified unedited watch imports as eligible and leaves existing run types alone. It is safe to run twice.

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0021_workout_detection.sql
```

- At 0021, **apply [0022_calendar_week.sql](lib/db/migrations/0022_calendar_week.sql) before starting the new version**. It adds the account’s calendar week start, defaulting to Monday. Changing it leaves workout dates intact and groups weekly totals by the selected day. It is safe to run twice.

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0022_calendar_week.sql
```

- At 0022, **apply [0023_google_calendar.sql](lib/db/migrations/0023_google_calendar.sql) before starting the new version**. This adds calendar connections and sent event references. Existing plans and watch credentials stay in place. It is safe to run twice.

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0023_google_calendar.sql
```

For older logs, follow the account upgrade below.

1. Finish and save any active workout first. Old browser drafts have no owner and are removed on first sign-in. Stop the old server and back up the database. Set `DATABASE_URL` to that database. Reserve schema push for empty databases. The post-merge hook only installs dependencies.
2. Apply only the missing migrations in order through [0006](lib/db/migrations/0006_plan_volume_targets.sql). [0004](lib/db/migrations/0004_plan_programming.sql) adds programming, [0005](lib/db/migrations/0005_plan_session_links.sql) links scheduled sessions to results, and 0006 copies legacy mileage and strength goals into weekly targets. An installation at 0004 needs the last two commands in this block before the account upgrade.

  ```sh
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0001_active_workouts.sql
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0002_profile_settings.sql
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0003_notification_preferences.sql
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0004_plan_programming.sql
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0005_plan_session_links.sql
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0006_plan_volume_targets.sql
  ```

3. Run [0007_accounts.sql](lib/db/migrations/0007_accounts.sql) once, using the original athlete’s email in place of the example. This transaction assigns existing data to one owner. It can safely be rerun. If you omit the email setting, the owner starts as `owner@bootstrap.invalid` and the first successful claim sets the address.

  ```sh
  export UFT_BOOTSTRAP_EMAIL="owner@example.com"
  PGOPTIONS="-c uft.bootstrap_email=$UFT_BOOTSTRAP_EMAIL" psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0007_accounts.sql
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0008_competition_flag.sql
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0009_sports_activities.sql
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0010_stair_climbing.sql
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0011_cross_training.sql
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0012_device_sync.sql
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0013_goals.sql
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0014_plan_sharing.sql
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0015_track_results.sql
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0016_plan_lifecycle.sql
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0017_events.sql
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0018_event_goals.sql
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0019_event_results.sql
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0020_workout_recordings.sql
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0021_workout_detection.sql
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0022_calendar_week.sql
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f lib/db/migrations/0023_google_calendar.sql
  ```

4. Generate a random one-time code with `openssl rand -hex 32`. Store it privately as `UFT_BOOTSTRAP_TOKEN` in the API environment and give it only to the owner. Start the updated app. Under **Create account**, submit the owner’s email and a new password, then enter the setup code when prompted. All signups require this claim until the owner has signed up. Without a code of at least 32 characters the log stays locked.
5. Verify the original history and profile, remove `UFT_BOOTSTRAP_TOKEN` from the API environment and restart. Other athletes can now create empty accounts. If the old database had multiple Strava connections, only the newest remains active. The others are retained in the restricted `strava_tokens_legacy` table. Treat the database and backups as sensitive.

### Deployment and checks

The web build is an [installable progressive web app](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable). Serve the contents of `artifacts/training-log/dist/public/` at the app root or the path set at build time, such as `BASE_PATH=/uft/`. Serve `sw.js` there as JavaScript with `Cache-Control: no-cache` and `manifest.webmanifest` with `Content-Type: application/manifest+json`. Return the files directly before applying any fallback to `index.html`.

Only production builds register the [service worker](https://web.dev/articles/service-worker-lifecycle). It caches static HTML, the app icons, versioned scripts and styles, and all seven local IBM Plex weights. It never intercepts or caches `/api` requests or saves rendered athlete pages. An offline reload can show a reconnect message and confirm a locally saved workout draft. Opening your log and saving to history require a connection. Development commands, including `pnpm dev:tailscale`, keep live updates enabled and skip the worker.

#### Preview the production web app locally

Stop the development servers. With `DATABASE_URL` set, start the local API in one Terminal window. Allow the preview’s exact address so sign-in and edits work.

```sh
UFT_APP_ORIGIN=http://127.0.0.1:5197 PORT=8080 pnpm --filter @workspace/api-server run dev
```

In a second window in the app folder, build the web app and run Vite preview on a separate port to keep its worker away from development.

```sh
pnpm --filter @workspace/training-log run build
PORT=5197 pnpm --filter @workspace/training-log run serve
```

Open [the preview](http://127.0.0.1:5197/) in Chrome. In **DevTools → Application**, check the manifest, icons and active worker. In **Network**, confirm that `/api` responses come from the server. Switch to **Offline**, reload and check the reconnect screen. Go back online and reload. With the tab open, repeat the web build in another window, then return to the tab. Choose **Reload** when **Update available** appears and you’re ready. Stop both servers with **Ctrl+C** in their windows.

#### Server settings and regression tests

- Serve the UI and `/api` from one HTTPS origin. Set `NODE_ENV=production` and `UFT_APP_ORIGIN` to the exact origin. A reverse proxy must overwrite forwarded client addresses. Set `UFT_TRUSTED_PROXIES` only to the explicit IP addresses or networks of trusted proxies, separated by commas. By default the server uses the direct peer IP.
- Passwords use Argon2id. A random HttpOnly, SameSite=Lax cookie expires in 30 days and uses Secure in production. Only the token digest is stored in PostgreSQL. Login and signup share in-memory limits of eight attempts per email and forty per IP per 15 minutes. Use shared rate limiting and shared OAuth state before scaling beyond one API process.
- Local logging works without a Strava account. The optional flow reads `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET` on the server. The default local callback is `http://127.0.0.1:5173/api/strava/callback`. Authorization returns to **Settings → Connected apps**. **Setup required** means the server cannot start authorization yet. Keep tokens, credentials, database backups and personal workout exports out of Git.
- `pnpm test` checks Tailscale hostname and environment handling, calendar dates, timer continuity, draft recovery, copying workouts, completed sets, save payloads, settings, rolling totals, combined history, sport filters, records, plan dates and workout links, document parsing and activity imports. `pnpm run build` runs the workspace type checks and builds the API, web app and Replit mockup sandbox. These checks need no database.
- For [API regression tests](artifacts/api-server/test/active-workouts.test.mjs), set `UFT_TEST_POSTGRES_URL` to a local maintenance connection such as `postgresql://127.0.0.1:5432/template1` with permission to create databases. Run `node --test artifacts/api-server/test/*.test.mjs`. Provider tests use simulated responses. The test creates an isolated database, starts a separate API on a free port and drops the test database afterward. It skips when the variable is absent.

### Check the phone layout

[The Playwright check](scripts/check-today.cjs) creates sample accounts and training records at both phone sizes. Run the app against a **disposable database** and set the test URL to its Network address. With Chrome installed, run the following in a second terminal. The temporary installation keeps Playwright out of the app dependencies. Set `UFT_SHOTS` to an output directory to save 390×844 screenshots.

```sh
test_tools=$(mktemp -d)
npm install --prefix "$test_tools" playwright
NODE_PATH="$test_tools/node_modules" PLAYWRIGHT_CHANNEL=chrome \
  UFT_PHONE_TEST_URL=http://192.168.1.23:5173 node scripts/check-today.cjs
```

## Next milestones

1. **Review plan adherence.** Summarize completed, skipped and outstanding sessions by week and sport. Show how logged time compares with the schedule while keeping training totals tied to actual workouts.
2. **Export the combined log.** Extend the existing run and lift exports to cover all 13 activities. Preserve pace and distance for endurance, sets and load for strength, and time for recovery.
3. **Make progress interpretable.** Add a VO₂ max trend only when an estimate has a known source, date, sport and units. Show missing data honestly. Keep running, cycling and lifting metrics distinct.
4. **Turn goals into scheduled sessions.** Use availability, recent training, equipment and event dates to select and scale reviewed plans. Show the proposed week before adding it to the calendar.
5. **Add account recovery.** Verify email ownership and support password resets that revoke open sessions. Validate live provider connections with multiple accounts.

## Code map

| Location | Responsibility |
| --- | --- |
| [Training log](artifacts/training-log/src/) | React, Vite, Tailwind, React Query, FullCalendar and Recharts |
| [Settings](artifacts/training-log/src/pages/settings.tsx) | Dashboard controls, browser theme, future mobile notification preferences and connected services |
| [Log Activity](artifacts/training-log/src/pages/activities-new.tsx) | Manual activity picker, sport-specific forms and saved session links |
| [Workout editor](artifacts/training-log/src/pages/activities-edit.tsx) | Shared manual forms, revision checks, reload and unsaved changes |
| [Active workout](artifacts/training-log/src/workout/) | Timer, draft, templates, searchable history, strength checklist and finish review |
| [Activity statistics](artifacts/training-log/src/lib/activity-stats.ts) | Weekly summaries and records for cross-training and recovery |
| [Planning rules](lib/planning/src/index.ts) | Shared date math, phase coverage and programming limits |
| [Plan builder](artifacts/training-log/src/components/plan-builder.tsx) | Goals, phase targets, daily sessions and document review |
| [Device connections](artifacts/api-server/src/routes/devices.ts) | Garmin and COROS authorization, encrypted storage, background sync and review |
| [API routes](artifacts/api-server/src/routes/) | Express routes, history, totals, templates, plans and Strava |
| [Database schema](lib/db/src/schema/) | PostgreSQL tables defined with Drizzle |
| [OpenAPI contract](lib/api-spec/openapi.yaml) | Contract for generated clients and validation, including calendar entries. Templates, plans, records and Strava still use direct requests. |
| [Original Replit notes](replit.md) | Historical notes under the early name AthleteLog. Use this README for current setup. |

Run `pnpm --filter @workspace/api-spec run codegen` after changing the contract. Keep generated clients and validators in sync. Add a dated entry to [the build log](BUILD-LOG.md) with each milestone, including the change, evidence, limitations and next step.
