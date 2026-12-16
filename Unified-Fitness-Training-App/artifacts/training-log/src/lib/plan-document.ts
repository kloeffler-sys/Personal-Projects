import pdfWorkerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"
import workerUrl from "tesseract.js/dist/worker.min.js?url"
import coreUrl from "tesseract.js-core/tesseract-core-lstm.wasm.js?url"
import englishUrl from "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url"
import type { Worker as OcrWorker } from "tesseract.js"
import { maxPlanText } from "./plan-scan.ts"

const maxBytes = 12 * 1024 * 1024
const maxPages = 15
const longEdge = 2200

class DocumentError extends Error { override name = "DocumentError" }

async function createReader(signal: AbortSignal) {
  const { createWorker, OEM } = await import("tesseract.js")
  signal.throwIfAborted()
  // The library reports some startup errors only to its error handler.
  return new Promise<OcrWorker>((resolve, reject) => {
    createWorker("eng", OEM.LSTM_ONLY, {
      workerPath: workerUrl,
      workerBlobURL: false,
      // Keep Tesseract's appended "/eng.traineddata.gz" in the URL fragment
      // so the request goes to Vite's fingerprinted, same-origin language file.
      langPath: englishUrl + "#",
      // Tesseract recognizes a core file by the URL's last two characters.
      corePath: coreUrl + "#core.js",
      cacheMethod: "none",
      errorHandler: reject,
    }).then(resolve, reject)
  })
}

async function imageCanvas(file: File) {
  const image = await createImageBitmap(file)
  try {
    const canvas = document.createElement("canvas")
    const scale = Math.min(1.5, longEdge / Math.max(image.width, image.height))
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new DocumentError("This browser can’t read images. Paste the plan text instead.")
    ctx.fillStyle = "white"
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas
  } finally {
    image.close()
  }
}

type ReadingStatus = (message: string) => void
type Recognize = (canvas: HTMLCanvasElement) => Promise<string>

async function readPdf(file: File, signal: AbortSignal, status: ReadingStatus, recognize: Recognize) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs")
  pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl
  const data = new Uint8Array(await file.arrayBuffer())
  signal.throwIfAborted()
  const task = pdfjs.getDocument({ data, useWorkerFetch: false, maxImageSize: 20_000_000 })
  const cancel = () => { void task.destroy() }
  signal.addEventListener("abort", cancel, { once: true })
  try {
    const pdf = await task.promise
    if (pdf.numPages > maxPages) throw new DocumentError("Choose a PDF with 15 pages or fewer, or paste the part you want to review.")
    let result = ""
    for (let i = 1; i <= pdf.numPages; i++) {
      signal.throwIfAborted()
      status("Reading page " + i + " of " + pdf.numPages + "…")
      const page = await pdf.getPage(i)
      try {
        const { items } = await page.getTextContent()
        let text = ""
        let lastY: number | undefined
        for (const item of items) {
          if (!("str" in item)) continue
          const y = item.transform[5]
          if (lastY !== undefined && Math.abs(y - lastY) > 3) text += "\n"
          text += item.str + (item.hasEOL ? "\n" : " ")
          lastY = item.hasEOL ? undefined : y
        }
        if (!/[a-z]{2,}/i.test(text.replace(/^\s*page\s+\d+(?:\s+of\s+\d+)?\s*$/gim, ""))) {
          const size = page.getViewport({ scale: 1 })
          const viewport = page.getViewport({ scale: Math.min(3, longEdge / Math.max(size.width, size.height)) })
          const canvas = document.createElement("canvas")
          canvas.width = Math.ceil(viewport.width)
          canvas.height = Math.ceil(viewport.height)
          await page.render({ canvas, viewport }).promise
          text = await recognize(canvas)
        }
        if (text.trim()) result += (result ? "\n" : "") + text.trim()
        if (result.length > maxPlanText) break
      } finally {
        page.cleanup()
      }
    }
    return result
  } finally {
    signal.removeEventListener("abort", cancel)
    await task.destroy()
  }
}

export async function readPlanDocument(file: File, signal: AbortSignal, status: ReadingStatus) {
  if (file.size > maxBytes) throw new DocumentError("Choose a file under 12 MB, or paste the plan text.")
  let worker: OcrWorker | undefined
  const stop = () => { void worker?.terminate() }
  const recognize: Recognize = async (canvas) => {
    signal.throwIfAborted()
    status("Reading printed text on this device…")
    worker ??= await createReader(signal)
    signal.throwIfAborted()
    return (await worker.recognize(canvas)).data.text
  }
  signal.addEventListener("abort", stop, { once: true })
  try {
    let text: string
    if (/\.(?:txt|md|csv|tsv)$/i.test(file.name) || file.type === "text/plain") {
      text = await file.text()
    } else if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
      text = await readPdf(file, signal, status, recognize)
    } else if (/^image\/(?:jpeg|webp|png)$/.test(file.type) || /\.(?:jpe?g|webp|png)$/i.test(file.name)) {
      text = await recognize(await imageCanvas(file))
    } else {
      throw new DocumentError("Choose a PDF, JPG, PNG, WebP or plain text file, or paste the plan below.")
    }
    signal.throwIfAborted()
    text = text.trim()
    if (text.length > maxPlanText) throw new DocumentError("This plan exceeds 50,000 characters. Paste a shorter section to review.")
    if (!text || text.includes("\0")) throw new DocumentError("No readable text found. Try a clearer image or paste the plan below.")
    return { text, usedOcr: Boolean(worker) }
  } catch (error) {
    if (error instanceof DocumentError || signal.aborted) throw error
    throw new DocumentError("Couldn’t read this file. Try an unlocked PDF, a clear photo of printed text or paste the plan below.")
  } finally {
    signal.removeEventListener("abort", stop)
    await worker?.terminate()
  }
}
