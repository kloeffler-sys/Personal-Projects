import { validDate } from "@workspace/planning"

export type TipPreferences = { enabled: boolean; hidden: Record<string, string> }

// Prefer browser storage. If reading or writing fails, keep the athlete's
// most recent choice for this visit, including across dashboard navigation.
export function createTipStore(storage: () => Pick<Storage, "getItem" | "setItem">) {
  const memory = new Map<number, TipPreferences>()
  const key = (id: number) => "uft.training-buddy." + id
  function save(id: number, prefs: TipPreferences) {
    try {
      storage().setItem(key(id), JSON.stringify(prefs))
      memory.delete(id)
    } catch {
      memory.set(id, prefs)
    }
  }
  function read(id: number, today: string): TipPreferences {
    let value = memory.get(id)
    if (!value) {
      try { value = JSON.parse(storage().getItem(key(id)) ?? "null") } catch { /* Use the defaults. */ }
    }
    const entries = Object.entries(value?.hidden ?? {})
    const hidden = Object.fromEntries(entries.filter(([, until]) => typeof until === "string" && validDate(until) && until > today))
    const result = { enabled: value?.enabled !== false, hidden }
    if (entries.length !== Object.keys(hidden).length) save(id, result)
    return result
  }
  return { read, save, key }
}

export const tipStore = createTipStore(() => localStorage)
