// Window dispatches popstate at the event target. A capture option alone
// cannot ensure our handler runs before an earlier router subscription.
// Register once before mounting React, but only guard a mounted editor.
let guard: ((event: PopStateEvent) => void) | undefined

export function handleEditNavigation(event: PopStateEvent) {
  guard?.(event)
}

export function guardEditNavigation(browser: Pick<Window, "history" | "location">, confirmLeave: () => boolean) {
  const url = browser.location.href
  const state = browser.history.state
  guard = event => {
    if (browser.location.href === url || confirmLeave()) return
    event.stopImmediatePropagation()
    browser.history.pushState(state, "", url)
  }
  return () => { guard = undefined }
}
