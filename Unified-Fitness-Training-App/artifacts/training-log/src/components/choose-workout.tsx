import { useLayoutEffect, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Plus } from "lucide-react"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { TemplateList } from "@/components/template-list"
import { WorkoutTemplateForm } from "@/components/workout-template-form"
import { templateQuery, type WorkoutTemplate } from "@/lib/workout-templates"
import { dialogStyle } from "@/workout/shared"

export function ChooseWorkout({ onChoose, onClose, onDirtyChange }: {
  onChoose: (template: WorkoutTemplate | null) => void
  onClose: () => void
  onDirtyChange: (value: boolean) => void
}) {
  const templates = useQuery(templateQuery)
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState({ dirty: false, saving: false })
  const [panel, setPanel] = useState<HTMLDivElement | null>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const createButton = useRef<HTMLButtonElement>(null)

  // Keep browser Back and reload under the builder's existing discard guard.
  useLayoutEffect(() => {
    onDirtyChange(form.dirty)
    return () => onDirtyChange(false)
  }, [form.dirty, onDirtyChange])

  // Some mobile keyboards shrink the visual viewport without changing 100dvh.
  // Keep the whole editor scrollable inside the remaining visible area.
  useLayoutEffect(() => {
    const viewport = window.visualViewport
    if (!viewport || !panel) return
    const fit = () => {
      panel.style.maxHeight = Math.max(1, viewport.height - 32) + "px"
      panel.style.top = (viewport.offsetTop + viewport.height / 2) + "px"
    }
    fit()
    viewport.addEventListener("resize", fit)
    viewport.addEventListener("scroll", fit)
    return () => {
      viewport.removeEventListener("resize", fit)
      viewport.removeEventListener("scroll", fit)
    }
  }, [panel])

  function mayDiscard() {
    return !form.saving && (!form.dirty || window.confirm("Discard your unsaved template changes?"))
  }

  function cancel() {
    if (!mayDiscard()) return
    setForm({ dirty: false, saving: false })
    setCreating(false)
    requestAnimationFrame(() => createButton.current?.focus())
  }

  return <Dialog open onOpenChange={open => {
    if (!open && (!creating || mayDiscard())) onClose()
  }}>
    <DialogContent ref={setPanel} className={dialogStyle + " block max-h-[calc(100dvh-2rem)] space-y-5 overscroll-contain"}
      onOpenAutoFocus={event => { event.preventDefault(); title.current?.focus() }}
      onCloseAutoFocus={event => event.preventDefault()}
      onInteractOutside={event => { if (creating) event.preventDefault() }}>
      <div className="space-y-1.5 pr-7">
        <DialogTitle ref={title} tabIndex={-1} className="text-xl font-bold tracking-tight outline-none">
          {creating ? "New template" : "Choose a workout"}
        </DialogTitle>
        <DialogDescription>{creating
          ? "Save this workout to your templates and use it for this session."
          : "Choose the exercises and sets for this strength session."}</DialogDescription>
      </div>
      {creating ? <WorkoutTemplateForm inline onStateChange={setForm} onSave={onChoose} onCancel={cancel} />
        : <>
          <TemplateList templates={templates} onChoose={onChoose} />
          <div className="grid grid-cols-2 gap-2">
            <Button ref={createButton} type="button" className="h-11 gap-1.5 px-2" variant={templates.data?.length ? "outline" : "default"}
              onClick={() => { setCreating(true); panel?.scrollTo(0, 0) }}>
              <Plus aria-hidden className="size-4" />New template
            </Button>
            <Button type="button" className="h-11 px-2" variant="outline" onClick={() => onChoose(null)}>No template</Button>
          </div>
        </>}
    </DialogContent>
  </Dialog>
}
