// Run against a disposable development database. Creates a fresh test account per size.
// Playwright can be installed outside the workspace (see README).
const assert = require("node:assert/strict")
const { randomUUID } = require("node:crypto")
const { join } = require("node:path")
const { chromium } = require("playwright")

const url = process.env.UFT_PHONE_TEST_URL
assert(url, "Set UFT_PHONE_TEST_URL to the Vite URL for a disposable test database")

async function check(browser, width, height) {
  const page = await browser.newPage({ baseURL: url, viewport: { width, height }, isMobile: true, hasTouch: true })
  page.setDefaultTimeout(10000)
  const link = name => page.getByRole("link", { name, exact: true })
  const button = name => page.getByRole("button", { name, exact: true })
  const today = page.getByRole("region", { name: /^Today/ })
  const done = page.getByRole("region", { name: "Done today" })
  const errors = []
  page.on("pageerror", error => errors.push(error.message))
  const date = await page.evaluate(() => new Date().toLocaleDateString("sv-SE"))
  const data = { email: randomUUID() + "@example.invalid", password: randomUUID() }
  async function save(path, body, method = "POST") {
    const response = await page.request.fetch("/api/" + path, {
      method, data: body, headers: { Origin: new URL(url).origin },
    })
    assert(response.ok(), path + " returned " + response.status())
    return response.json()
  }
  await save("auth/signup", data)
  await save("profile", {
    displayName: "Alex", primarySport: "hybrid", trainingDaysPerWeek: 4,
    focusAreas: ["Endurance"], favoriteModalities: ["cycling"], dashboardModalities: ["cycling", "strength", "running"],
  }, "PUT")
  const plan = {
    name: "Spring base", startDate: date, totalWeeks: 4,
    phases: [{ phaseName: "Base", weekStart: 1, weekEnd: 4 }],
    programming: { interval: "day", weeks: 1, sessions: [] },
  }
  const { id } = await save("plans", plan)

  async function layout(label) {
    await page.evaluate(() => document.fonts.ready)
    await page.evaluate(() => Promise.allSettled(document.getAnimations().filter(a =>
      a.effect.getTiming().iterations !== Infinity).map(a => a.finished)))
    const issues = await page.evaluate(() => {
      const issues = []
      const checks = document.querySelectorAll("html, body, main, [role=dialog], button, a[href], .fc-daygrid-event, .fc-daygrid-day-frame, input, select, textarea, [role=combobox]")
      for (const el of checks) {
        // The wrapping label is the tap target for a checkbox, radio or switch.
        const toggle = el.matches('input[type="checkbox"], input[type="radio"], button[role="switch"]')
        const target = toggle ? el.closest("label") ?? el : el
        const rect = target.getBoundingClientRect()
        if (!rect.width || !rect.height || el.closest('[aria-hidden=true], [inert]') || el.matches("input[type=file]")) continue
        const name = el.getAttribute("aria-label") || el.innerText?.trim().slice(0, 30) || el.tagName
        if (el.matches("html, body, main, [role=dialog]")) {
          if (el.scrollWidth > el.clientWidth + 1) issues.push(name + " overflows by " + (el.scrollWidth - el.clientWidth))
        } else if (rect.height < 44) issues.push(name + " height " + rect.height)
        if (!toggle && el.matches("input, select, textarea, [role=combobox]") && parseFloat(getComputedStyle(el).fontSize) < 16) {
          issues.push(name + " text below 16px")
        }
      }
      return issues
    })
    assert.deepEqual(issues, [], label + " at " + width + ": " + issues.join(", "))
  }
  async function snapshot(label) {
    await layout(label)
    if (width !== 390 || !process.env.UFT_SHOTS) return
    await button("Dismiss notification").first().waitFor({ state: "hidden" })
    await page.screenshot({ path: join(process.env.UFT_SHOTS, label + ".png"), animations: "disabled" })
  }

  await page.context().clearCookies()
  await page.goto("/sign-in")
  await page.getByLabel("Email").fill(data.email)
  await page.getByLabel("Password", { exact: true }).fill(data.password)
  await layout("Sign in")
  await button("Sign in").click()
  await today.getByText("Rest day").waitFor()
  await page.getByTestId("stat-dashboard-weekly-workouts").getByText("0", { exact: true }).waitFor()
  assert.equal(await done.count(), 0)
  await snapshot("rest")
  plan.programming.sessions.push({
    id: randomUUID(), date, sport: "cycling", time: "07:30", durationMinutes: 45,
    title: "Endurance ride", notes: "Stay at a conversational pace.",
  })
  await save("plans/" + id, plan, "PUT")
  await page.reload()
  await today.getByText("Endurance ride").waitFor()
  await snapshot("planned")
  const navigation = await page.evaluate(() => performance.timeOrigin)
  await button("Skip").click()
  await button("Skip session").click()
  await button("Undo skip").click()
  await today.getByRole("link", { name: "Start workout" }).click()
  await button("Start workout").click()
  await button("Pause timer").waitFor()
  await layout("Active workout")
  await link("Dashboard").click()
  await link("Resume workout").click()
  assert.equal(new URL(page.url()).search, "")
  await button("Discard session").click()
  await button("Discard").click()
  await link("Dashboard").click()
  await link("Log as done").click()
  await page.getByTestId("input-activity-duration").fill("42")
  await page.getByTestId("input-activity-distance").fill("12.5")
  await layout("Log as done")
  await button("Save activity").click()
  await page.waitForURL(/tab=history/)
  await link("Dashboard").click()
  await done.getByText("Planned: Endurance ride").waitFor()
  await done.getByText("1 workout · 42 min · 12.5 mi").waitFor()
  await snapshot("logged")
  await done.getByRole("link", { name: "Edit" }).click()
  await page.getByTestId("input-activity-duration").fill("41")
  await button("Save changes").click()
  await done.getByText("1 workout · 41 min · 12.5 mi").waitFor()
  assert.equal(await page.evaluate(() => performance.timeOrigin), navigation, "dashboard updates without a reload")

  await link("Start workout").click()
  await page.getByText("Start a workout", { exact: true }).waitFor()
  await layout("Start workout")
  await link("Log Activity").first().click()
  await page.getByTestId("activity-type-run").waitFor()
  await layout("Log Activity")
  await page.goto("/calendar?date=" + date)
  await button("Close day details").waitFor()
  await layout("Calendar")
  const legs = await save("templates", { name: "Legs", exercises: [
    { exerciseName: "Squat", defaultSets: 3, defaultReps: 5, defaultWeightLbs: 135 },
    { exerciseName: "RDL", defaultSets: 2, defaultReps: 8, defaultWeightLbs: 95 },
  ] })
  await page.goto("/progress?tab=plans&new=1")
  await page.getByPlaceholder("Spring training").fill("Sample plan")
  // The occupied personal slot queues a new plan. A new group plan can
  // still start today, keeping both workouts on the dashboard.
  const start = page.getByLabel("Start date", { exact: true })
  const afterBase = new Date(Date.parse(date) + plan.totalWeeks * 7 * 86400000).toISOString().slice(0, 10)
  assert.equal(await start.inputValue(), afterBase)
  await page.getByText("Starts the day after Spring base ends.").waitFor()
  await page.getByRole("switch", { name: "This plan is for a group" }).click()
  assert.equal(await start.inputValue(), date)
  await layout("Plan goal")
  await button("Endurance").click()
  await button("Phases & volume").click()
  await button("Schedule sessions").waitFor()
  await layout("Phases")
  await button("Schedule sessions").click()
  await button("Weeks").click()
  await page.getByTestId("add-plan-session").click()
  await button("Remove session 1").waitFor()
  await layout("Plan schedule")
  await page.getByLabel("Activity", { exact: true }).selectOption("strength")
  const chooser = page.getByRole("dialog", { name: "Choose a workout" })
  await chooser.getByRole("button", { name: /^Legs/ }).click()
  assert.equal(await page.getByLabel("Session name", { exact: true }).inputValue(), "Legs")
  await page.getByRole("button", { name: /^Save day,/ }).click()
  await page.waitForURL(/\/progress\?tab=plans&edit=\d+$/)
  const createdId = Number(new URL(page.url()).searchParams.get("edit"))
  const { tomorrow, nextDate } = await page.evaluate(() => {
    const next = new Date()
    next.setHours(36, 0, 0, 0)
    return { tomorrow: next.getTime(), nextDate: next.toLocaleDateString("sv-SE") }
  })
  await page.getByRole("status").filter({ hasText: /^Saved .*\. Now on / }).waitFor()
  assert.equal(await page.getByTestId("plan-day-" + nextDate).getAttribute("aria-pressed"), "true")
  await page.getByText("Nothing planned yet.").waitFor()
  await layout("Next empty day")
  assert.equal(await page.evaluate(() => document.activeElement.id), "selected-day-heading")

  await page.getByTestId("plan-day-" + date).click()
  const panel = page.locator("#selected-day-sessions")
  for (const name of ["Start workout", "Log as done"]) await panel.getByRole("link", { name }).waitFor()
  for (const name of ["Link existing", "Skip"]) await panel.getByRole("button", { name }).waitFor()
  await layout("Saved day")

  // Narrow the saved window so the dashboard still checks an unscheduled tomorrow.
  await button("Day by day").click()
  await button("Finish Scheduling").click()
  await page.waitForURL("**/progress?tab=plans&view=active&plan=" + createdId)
  const plans = await page.request.get("/api/plans")
  assert(plans.ok())
  const created = (await plans.json()).filter(p => p.id !== id)
  assert.equal(created.length, 1, "Save day and Finish Scheduling must create only one new plan")
  assert.equal(created[0].id, createdId)
  assert.equal(created[0].forGroup, true)
  assert.equal(created[0].programming.interval, "day")
  assert.deepEqual(created[0].programming.sessions.map(s => s.date), [date])
  assert.equal(created[0].programming.sessions[0].templateId, legs.id)
  await link("Dashboard").click()
  await today.getByText("1 of 2 done").waitFor()
  await layout("Multiple plans")
  await today.getByRole("link", { name: "Start workout" }).click()
  const preview = page.getByRole("dialog", { name: "Legs" })
  await preview.getByText("Squat", { exact: true }).waitFor()
  await preview.getByText("RDL", { exact: true }).waitFor()
  assert.equal(await preview.getByRole("combobox").inputValue(), String(legs.id))
  await preview.getByRole("button", { name: "Start workout" }).click()
  await button("Pause timer").waitFor()
  assert.equal(await page.getByLabel("Squat, set 3, weight in pounds").inputValue(), "135")
  assert.equal(await page.getByLabel("RDL, set 2, reps").inputValue(), "8")
  await button("Discard session").click()
  await button("Discard").click()
  await link("Dashboard").click()
  await today.getByText("1 of 2 done").waitFor()

  // A suspended tab can wake up the next day without a navigation.
  await done.waitFor()
  await page.clock.setFixedTime(tomorrow)
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")))
  await today.getByText("Today isn't scheduled yet").waitFor()
  assert.equal(await done.count(), 0)

  // A unit select taking the whole row can cover a focused numeric input
  // without overflowing the page. Check the controls themselves.
  await page.goto("/prs")
  for (const action of ["Add a result", "Add goal"]) {
    await button(action).click()
    const dialog = page.getByRole("dialog")
    await dialog.getByLabel("Measure", { exact: true }).selectOption("distance")
    const unit = dialog.getByLabel("Distance unit")
    const number = dialog.getByRole("spinbutton")
    await number.fill("18.75")
    await unit.selectOption("mi")
    await number.focus()
    const field = await number.boundingBox()
    const picker = await unit.boundingBox()
    assert(field.width >= 120 && picker.width >= 60, action + " distance controls must be readable")
    assert(field.x + field.width + 8 <= picker.x, action + " unit overlaps distance")
    await page.keyboard.press("Escape")
    await dialog.waitFor({ state: "hidden" })
  }
  assert.deepEqual(errors, [])
  console.log(width + "×" + height + " passed")
  await page.close()
}

async function main() {
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL })
  try {
    await check(browser, 390, 844)
    await check(browser, 375, 812)
  } finally {
    await browser.close()
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
