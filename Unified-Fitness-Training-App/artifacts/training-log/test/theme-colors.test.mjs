import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import test from "node:test"

const src = new URL("../src/", import.meta.url)
const palette = /\b(?:text|bg|border|ring|fill|stroke|from|via|to|accent|outline|decoration|shadow|divide|placeholder)-(?:orange|emerald|green|amber|yellow|blue|sky|cyan|slate|purple|violet|rose|red|lime|teal|indigo|pink|gray|zinc|neutral|stone|fuchsia)-\d+\b/g
const hex = /#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})\b/gi

test("components use theme tokens, with color literals limited to swatches and Strava branding", () => {
  const violations = []
  for (const file of readdirSync(src, { recursive: true })) {
    if (!/\.tsx?$/.test(file)) continue
    const source = readFileSync(new URL(file, src), "utf8")
    assert.doesNotMatch(source, /gradient\(|bg-(?:gradient|linear|radial|conic)\b/, file)
    for (const match of source.matchAll(palette)) violations.push(file + " " + match[0])
    if (file === "lib/calendar-categories.ts" || file === "components/appearance-settings.tsx") continue
    for (const [color] of source.matchAll(hex)) {
      if (file === "components/strava-card.tsx" && ["#fc4c02", "#ff6c2e"].includes(color)) continue
      violations.push(file + " " + color)
    }
  }
  assert.deepEqual(violations, [])
})
