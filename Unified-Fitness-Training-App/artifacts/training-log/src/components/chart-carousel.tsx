import { useEffect, useRef, useState, type ReactNode } from "react"
import useEmblaCarousel from "embla-carousel-react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { Card } from "@/components/ui/card"
import { cn } from "@/lib/utils"

type Props = {
  slides: { label: string; content: ReactNode }[]
  label: string
  testId: string
  showLabels?: boolean
}

const controls = "a, button, input, select, textarea, label, [role=combobox], [role=switch]"
const arrowStyle = "inline-flex h-10 min-w-10 items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary"

export function ChartCarousel({ slides, label, testId, showLabels = false }: Props) {
  const multiple = slides.length > 1
  const previousDrag = useRef(false)
  const [viewport, carousel] = useEmblaCarousel({
    active: multiple, loop: true, align: "start",
    watchDrag: (api, event) => {
      const interactive = event.target instanceof Element && event.target.closest(controls)
      // Embla suppresses the click after a swipe, but touch swipes may never
      // dispatch one. Reset that guard on the next press of a drag-exempt control.
      if (interactive && previousDrag.current) api.reInit()
      previousDrag.current = !interactive
      return !interactive
    },
    breakpoints: { "(prefers-reduced-motion: reduce)": { duration: 0 } },
  })
  const [index, setIndex] = useState(0)
  useEffect(() => {
    if (!carousel) return
    const sync = () => setIndex(carousel.selectedScrollSnap())
    sync()
    carousel.on("select", sync).on("reInit", sync)
    return () => { carousel.off("select", sync).off("reInit", sync) }
  }, [carousel])

  if (!multiple) return <Card className="border-border/70">{slides[0]?.content}</Card>

  // The two Run charts have fixed destinations. The dashboard can have many
  // more charts, so its arrows always move relative to the current slide.
  const labeled = showLabels && slides.length === 2
  function arrow(side: "left" | "right") {
    const left = side === "left"
    const target = left ? 0 : 1
    const direction = left ? "Previous" : "Next"
    return <button type="button"
      aria-label={labeled ? slides[target].label : direction + " chart"}
      aria-pressed={labeled ? index === target : undefined}
      className={cn(arrowStyle, labeled && "h-11 px-1 text-sm aria-pressed:bg-primary/10 aria-pressed:text-action-selected sm:px-3",
        labeled && (left ? "justify-self-start" : "justify-self-end"))}
      onClick={() => {
        if (labeled) carousel?.scrollTo(target)
        else if (left) carousel?.scrollPrev()
        else carousel?.scrollNext()
      }}>
      {left && <ChevronLeft aria-hidden className="size-4 shrink-0" />}
      {labeled ? slides[target].label : <span className="hidden sm:inline">{direction}</span>}
      {!left && <ChevronRight aria-hidden className="size-4 shrink-0" />}
    </button>
  }

  const navigation = <div data-carousel-controls className={cn("items-center gap-1 border-border/60 px-2 py-1",
    labeled ? "grid grid-cols-[1fr_auto_1fr] border-b" : "flex justify-between border-t")}>
    {arrow("left")}
    <div className="flex min-w-0 items-center justify-center">
      {slides.map((slide, i) => (
        <button key={slide.label} type="button" aria-label={`Show ${slide.label} chart`}
          title={slide.label} aria-current={i === index ? "true" : undefined}
          className={cn("group grid h-10 w-6 min-w-0 place-items-center rounded-md focus-visible:ring-2 focus-visible:ring-primary sm:w-8",
            labeled && "h-11 w-8 sm:w-10")}
          onClick={() => carousel?.scrollTo(i)}>
          <span className={i === index ? "h-2 w-4 max-w-full rounded-full bg-primary" : "size-2 rounded-full bg-muted-foreground/50 group-hover:bg-muted-foreground"} />
        </button>
      ))}
    </div>
    {arrow("right")}
  </div>

  return (
    <Card role="region" aria-label={label} aria-roledescription="carousel" tabIndex={0}
      className="overflow-hidden border-border/70 focus-visible:ring-2 focus-visible:ring-primary"
      data-testid={testId}
      onKeyDown={event => {
        // Let the graph and its filters handle arrows while they have focus.
        if (event.target !== event.currentTarget && !(event.target as Element).closest(labeled ? "[data-carousel-controls]" : "button")) return
        if (event.key === "ArrowLeft") carousel?.scrollPrev()
        else if (event.key === "ArrowRight") carousel?.scrollNext()
        else return
        event.preventDefault()
      }}>
      {labeled && navigation}
      <div ref={viewport} className="cursor-grab select-none overflow-clip active:cursor-grabbing">
        <div className="flex touch-pan-y touch-pinch-zoom">
          {/* Keep both charts mounted and full width. Only the active Run
              chart sets the height, even as filters or plan targets change. */}
          {slides.map((slide, i) => (
            <div key={slide.label} className={cn("min-w-0 shrink-0 grow-0 basis-full", labeled && i !== index && "h-0")}
              role="group" aria-roledescription="slide" aria-label={`${slide.label}, ${i + 1} of ${slides.length}`}
              aria-hidden={i !== index} inert={i !== index}>
              {slide.content}
            </div>
          ))}
        </div>
      </div>
      {!labeled && navigation}
      <span role="status" className="sr-only">{slides[index]?.label}, {index + 1} of {slides.length}</span>
    </Card>
  )
}
