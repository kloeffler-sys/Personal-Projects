import type { ComponentProps } from "react"

export function CompetitionField(props: ComponentProps<"input">) {
  return <label className="flex min-h-11 w-fit cursor-pointer items-center gap-2 text-sm font-medium">
    <input {...props} type="checkbox" className="size-5 shrink-0 accent-primary" />
    Race / competition
  </label>
}
