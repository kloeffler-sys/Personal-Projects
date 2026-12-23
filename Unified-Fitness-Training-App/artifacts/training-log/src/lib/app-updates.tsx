import { ToastAction } from "@/components/ui/toast"
import { toast } from "@/hooks/use-toast"

export function watchForUpdates(registration: ServiceWorkerRegistration) {
  let announced: ServiceWorker | null = null

  function announce() {
    const update = registration.waiting
    if (!registration.active || !update || update === announced) return
    announced = update
    function reload() {
      // Only the tab whose athlete chose Reload should refresh.
      const waiting = registration.waiting
      if (!waiting) return window.location.reload()
      navigator.serviceWorker.addEventListener("controllerchange", () => window.location.reload(), { once: true })
      waiting.postMessage("ACTIVATE_UPDATE")
    }
    toast({
      variant: "notice",
      title: "Update available",
      duration: Infinity,
      action: <ToastAction altText="Reload to update the app" onClick={reload}>Reload</ToastAction>,
    })
  }

  function watchInstaller() {
    const worker = registration.installing
    worker?.addEventListener("statechange", () => {
      if (worker.state === "installed") announce()
    })
  }

  registration.addEventListener("updatefound", watchInstaller)
  watchInstaller()
  announce()
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && navigator.onLine) {
      void registration.update().catch(() => { /* Keep the current build when unreachable. */ })
    }
  })
}
