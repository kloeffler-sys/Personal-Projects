import { useBrowserLocation, type BrowserLocationHook } from "wouter/use-browser-location"

// Only mark in-app navigations that pushed an entry. A fresh link or a
// completed session has no known previous page and must not leave the app.
export const useWorkoutLocation: BrowserLocationHook = options => {
  const [path, navigate] = useBrowserLocation(options)
  return [path, (url, opts) => {
    if (!opts?.replace && /\/(workouts\/(run|activity)|lifts)\/\d+$/.test(String(url))) {
      navigate(url, { state: { workoutBack: true } })
    } else navigate(url, opts)
  }]
}
