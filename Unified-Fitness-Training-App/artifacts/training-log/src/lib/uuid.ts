import { formatUuid } from "@workspace/devices"

export function randomUuid() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID()
  // On local HTTP only getRandomValues is available. Set the UUID v4 version and variant.
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  return formatUuid(bytes)
}
