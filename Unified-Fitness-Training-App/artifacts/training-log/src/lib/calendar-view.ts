import { addDays, validDate } from "@workspace/planning"
import type { WeekStartsOn } from "@workspace/api-client-react"

export type CalendarView = "month" | "week"
const storageKey = "uft.calendar.view"

export function readCalendarView(): CalendarView {
  try {
    if (localStorage.getItem(storageKey) === "week") return "week"
  } catch { /* A private browser may block even reading localStorage. */ }
  return "month"
}

export function saveCalendarView(view: CalendarView) {
  try { localStorage.setItem(storageKey, view) } catch { /* The page keeps its in-memory choice. */ }
}

export function calendarSelection(search: string) {
  const date = new URLSearchParams(search).get("date")
  return date && validDate(date) ? date : null
}

// Only the display calendar is configurable. Plans and charts use mondayOf().
export function firstCalendarDay(date: string, firstDay: WeekStartsOn) {
  return addDays(date, -((new Date(date).getUTCDay() - firstDay + 7) % 7))
}

// A null anchor follows the local clock. A selected date takes precedence
// over the last location, including when arriving via Back or an event link.
export function calendarDate(selected: string | null, anchor: string | null, today: string) {
  return selected ?? anchor ?? today
}

export function moveCalendar(view: CalendarView, date: string, direction: -1 | 0 | 1, today: string) {
  if (!direction) return null
  if (view === "week") return addDays(date, 7 * direction)
  const start = date.slice(0, 7) + "-01"
  const key = addDays(start, direction === -1 ? -1 : 31).slice(0, 7)
  return today.startsWith(key) ? null : key + "-01"
}

const monthTitle = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" })
const shortDate = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" })
const withYear = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" })

export function calendarPeriod(view: CalendarView, date: string, firstDay: WeekStartsOn, today: string) {
  const month = date.slice(0, 7)
  if (view === "month") return {
    title: monthTitle.format(new Date(date)), current: today.startsWith(month),
    dates: [] as string[], months: [month], contains: (d: string) => d.startsWith(month),
  }
  const first = firstCalendarDay(date, firstDay)
  const dates = Array.from({ length: 7 }, (_, i) => addDays(first, i))
  const last = dates[6]
  const years = !first.startsWith(today.slice(0, 4)) || !last.startsWith(today.slice(0, 4))
  const months = Array.from(new Set([first.slice(0, 7), last.slice(0, 7)]))
  const end = months.length === 1 ? Number(last.slice(-2)) : shortDate.format(new Date(last))
  const title = years
    ? withYear.format(new Date(first)) + " – " + withYear.format(new Date(last))
    : shortDate.format(new Date(first)) + " – " + end
  return { dates, title, months, current: dates.includes(today), contains: (d: string) => dates.includes(d) }
}
