import { Link } from "wouter"
import { Pencil } from "lucide-react"
import type { EditKind } from "@/lib/edit-session"

export function EditSessionLink({ kind, id, from = "history" }: {
  kind: EditKind; id: number; from?: "calendar" | "dashboard" | "lift" | "history"
}) {
  return <Link href={"/activities/" + kind + "/" + id + "/edit?from=" + from}
    data-testid={"edit-" + kind + "-" + id}
    className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-primary hover:bg-primary/10 hover:underline">
    <Pencil className="size-3.5" aria-hidden />Edit
  </Link>
}
