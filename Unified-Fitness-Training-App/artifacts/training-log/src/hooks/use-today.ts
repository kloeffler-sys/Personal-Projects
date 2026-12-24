import { useEffect, useState } from "react"
import { localDateInput, trainingDate } from "@/lib/training"

// Recompute from the local clock on waking a suspended tab. A calendar day
// need not be 24 hours, so schedule against the next local midnight.
export function useToday() {
  const [today, setToday] = useState(() => localDateInput())
  useEffect(() => {
    let timer: number
    function update() {
      window.clearTimeout(timer)
      const day = localDateInput()
      setToday(day)
      const tomorrow = trainingDate(day)
      tomorrow.setHours(24, 0, 0, 0)
      timer = window.setTimeout(update, Math.max(0, tomorrow.getTime() - Date.now()) + 100)
    }
    update()
    document.addEventListener("visibilitychange", update)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener("visibilitychange", update)
    }
  }, [])
  return today
}
