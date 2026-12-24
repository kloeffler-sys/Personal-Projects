import { useEffect, useState } from "react"
import { tipStore, type TipPreferences } from "@/lib/tip-preferences"

export function useTipPreferences(id: number, today: string) {
  const [preferences, setPreferences] = useState(() => tipStore.read(id, today))
  useEffect(() => {
    const refresh = () => setPreferences(tipStore.read(id, today))
    refresh()
    function sync(event: StorageEvent) {
      if (event.key === null || event.key === tipStore.key(id)) refresh()
    }
    window.addEventListener("storage", sync)
    return () => window.removeEventListener("storage", sync)
  }, [id, today])

  function update(next: TipPreferences) {
    tipStore.save(id, next)
    setPreferences(next)
  }

  return [preferences, update] as const
}
