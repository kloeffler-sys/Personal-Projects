import { Monitor, Moon, Sun } from "lucide-react"
import { useTheme } from "next-themes"
import { cn } from "@/lib/utils"

const themes = [
  { value: "dark", label: "Dark", icon: Moon },
  { value: "light", label: "Light", icon: Sun },
  { value: "system", label: "System", icon: Monitor },
] as const

function ThemePreview({ dark }: { dark: boolean }) {
  return <div aria-hidden className={cn("absolute inset-0 flex gap-2 p-2", dark ? "bg-[#141414]" : "bg-[#F6F6F5]")}>
    <div className={cn("flex w-[23%] flex-col gap-2 rounded-md p-2", dark ? "bg-[#1F1F1F]" : "bg-white")}>
      <div className={cn("size-3 rounded", dark ? "bg-[#3D7EEA]" : "bg-[#2F6BD6]")} />
      {[0, 1, 2].map(i => <div key={i} className={cn("h-1 rounded", dark ? "bg-[#2C2C2C]" : "bg-[#DEDEDC]")} />)}
    </div>
    <div className="flex flex-1 flex-col gap-2 py-1">
      <div className="flex items-center justify-between">
        <div className={cn("h-1.5 w-2/5 rounded", dark ? "bg-[#ECECEC]" : "bg-[#161616]")} />
        <div className={cn("h-3 w-1/4 rounded", dark ? "bg-[#3370D8]" : "bg-[#2F6BD6]")} />
      </div>
      <div className={cn("flex flex-1 items-end gap-[5%] rounded-md px-2 py-1.5", dark ? "bg-[#1F1F1F]" : "bg-white")}>
        {[22, 55, 38, 82, 47, 67, 97, 76].map((height, i) =>
          <div key={height} style={{ height: `${height}%` }} className={cn("flex-1 rounded-t-sm", dark ? "bg-[#7CC49C]" : "bg-[#2F7350]", i === 7 && (dark ? "bg-[#8DB4F5]" : "bg-[#2F6BD6]"))} />)}
      </div>
    </div>
  </div>
}

export function AppearanceSettings() {
  const { theme, setTheme } = useTheme()
  return <fieldset className="space-y-5">
    <legend className="text-xl font-bold tracking-tight">Theme</legend>
    <p className="-mt-3 text-sm text-muted-foreground">Applies immediately in this browser. System follows your device’s appearance.</p>
    <div className="grid gap-3 sm:grid-cols-3">
      {themes.map(({ value, label, icon: Icon }) => <label key={value}
        className={cn("flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary sm:flex-col sm:items-stretch",
          theme === value ? "border-primary bg-primary/[.06] ring-1 ring-primary" : "border-border hover:border-primary/50")}>
        <span aria-hidden className="relative block h-20 w-28 shrink-0 overflow-hidden rounded-lg border sm:h-28 sm:w-full">
          <ThemePreview dark={value === "dark"} />
          {value === "system" && <span className="absolute inset-0 [clip-path:polygon(0_0,65%_0,35%_100%,0_100%)]"><ThemePreview dark /></span>}
        </span>
        <span className="flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold">
          <Icon aria-hidden className="size-4 text-muted-foreground" />
          {label}
          <input className="ml-auto size-4 accent-primary" type="radio" name="theme" value={value}
            checked={theme === value} onChange={() => setTheme(value)} />
        </span>
      </label>)}
    </div>
  </fieldset>
}
