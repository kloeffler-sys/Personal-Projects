import { useLayoutEffect, useMemo, useRef } from "react"
import { useLocation, useSearch } from "wouter"
import { discardConfirmation, guardEditNavigation } from "@/lib/edit-navigation"

export function useDiscardGuard(message: string) {
  const dirty = useRef(false)
  const confirmLeave = useMemo(() => discardConfirmation(window, dirty, message), [message])
  const [path] = useLocation()
  const search = useSearch()

  // A new plan's first save replaces ?new=1 with ?edit=ID without unmounting.
  // Declining Back must restore the latest editor URL and history state.
  useLayoutEffect(() => guardEditNavigation(window, confirmLeave), [path, search, confirmLeave])

  useLayoutEffect(() => {
    function close(event: BeforeUnloadEvent) {
      if (!dirty.current) return
      event.preventDefault()
      event.returnValue = true
    }
    function followLink(event: MouseEvent) {
      const link = event.target instanceof Element && event.target.closest("a[href]")
      if (!link || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
        link.getAttribute("target") === "_blank" || event.defaultPrevented) return
      if (!confirmLeave()) {
        event.preventDefault()
        event.stopPropagation()
      } else {
        dirty.current = false
      }
    }
    window.addEventListener("beforeunload", close)
    document.addEventListener("click", followLink, true)
    return () => {
      window.removeEventListener("beforeunload", close)
      document.removeEventListener("click", followLink, true)
    }
  }, [confirmLeave])
  return { dirty, confirmLeave }
}
