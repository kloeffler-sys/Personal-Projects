// Window dispatches popstate at the event target. A capture option alone
// cannot ensure our handler runs before an earlier router subscription.
// Register once before mounting React, but only guard a mounted editor.
type Browser = Pick<Window, "history" | "location">
let guard: { browser: Browser; url: string; state: unknown; confirmLeave: () => boolean } | undefined

export function discardConfirmation(browser: Pick<Window, "confirm">, dirty: { current: boolean }, message: string) {
  return () => !dirty.current || browser.confirm(message)
}

// Programmatic navigation (such as the Trends tab) does not fire popstate.
export function confirmEditNavigation() {
  return guard?.confirmLeave() ?? true
}

export function handleEditNavigation(event: PopStateEvent) {
  if (!guard) return
  const { browser, url, state, confirmLeave } = guard
  if (browser.location.href === url || confirmLeave()) return
  event.stopImmediatePropagation()
  browser.history.pushState(state, "", url)
}

export function guardEditNavigation(browser: Browser, confirmLeave: () => boolean) {
  const editor = { browser, url: browser.location.href, state: browser.history.state, confirmLeave }
  guard = editor
  return () => { if (guard === editor) guard = undefined }
}
