import { useLayoutEffect, useState } from "react"
import { useLocation, useParams } from "wouter"
import { useQuery } from "@tanstack/react-query"
import { ArrowLeft } from "lucide-react"
import { sessionFetch } from "@workspace/api-client-react"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { WorkoutTemplateForm } from "@/components/workout-template-form"
import { useDiscardGuard } from "@/hooks/use-discard-guard"
import { useToast } from "@/hooks/use-toast"
import type { WorkoutTemplate } from "@/lib/workout-templates"

async function fetchTemplate(id: number): Promise<WorkoutTemplate> {
  const response = await sessionFetch("/api/templates/" + id)
  if (!response.ok) throw new Error("Template not found")
  return response.json()
}

export default function TemplateForm() {
  const { id } = useParams<{ id?: string }>()
  const [, setLocation] = useLocation()
  const { toast } = useToast()
  const [state, setState] = useState({ dirty: false, saving: false })
  const { dirty, confirmLeave } = useDiscardGuard("Discard your unsaved template changes?")
  useLayoutEffect(() => { dirty.current = state.dirty }, [dirty, state.dirty])

  const existing = useQuery({
    queryKey: ["template", Number(id)],
    queryFn: () => fetchTemplate(Number(id)),
    enabled: !!id, retry: 1, networkMode: "always",
  })

  function cancel() {
    if (!state.saving && confirmLeave()) setLocation("/templates")
  }

  return <div className="mx-auto max-w-2xl space-y-6 animate-in fade-in duration-300">
    <div className="flex items-center gap-4">
      <Button type="button" variant="ghost" size="icon" aria-label="Back to templates" className="size-11 shrink-0"
        disabled={state.saving} onClick={cancel}><ArrowLeft className="size-5" /></Button>
      <div className="min-w-0">
        <h1 className="text-3xl font-bold tracking-tight">{id ? "Edit Template" : "New Template"}</h1>
        <p className="mt-1 break-words text-muted-foreground">
          {id ? existing.data && `Editing "${existing.data.name}"` : "Define a reusable workout structure."}
        </p>
      </div>
    </div>
    {id && !existing.data ? existing.isPending ? <Skeleton className="h-48" /> :
      <div role="alert" className="space-y-2">
        <p>Couldn’t load this template.</p>
        <Button variant="outline" className="h-11" onClick={() => existing.refetch()}>Retry</Button>
      </div>
    : <WorkoutTemplateForm key={id ?? "new"} template={existing.data} onStateChange={setState} onCancel={cancel}
        onSave={() => {
          dirty.current = false
          toast({ title: id ? "Template updated" : "Template created" })
          setLocation("/templates")
        }} />}
  </div>
}
