// Private-network HTTP lacks SubtleCrypto. Preserve the exact UUIDv5 import
// identity used by localhost and HTTPS. Only for non-secret deduplication keys.
// SHA-1 block processing: https://www.rfc-editor.org/rfc/rfc3174#section-6
const rotate = (value: number, bits: number) => (value << bits) | (value >>> (32 - bits))
const constants = [0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xca62c1d6]

export function importDigest(input: Uint8Array) {
  const bytes = new Uint8Array(Math.ceil((input.length + 9) / 64) * 64)
  const view = new DataView(bytes.buffer)
  bytes.set(input)
  bytes[input.length] = 0x80
  view.setBigUint64(bytes.length - 8, BigInt(input.length) * 8n)

  const state = new Uint32Array([0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0])
  const words = new Uint32Array(80)
  for (let offset = 0; offset < bytes.length; offset += 64) {
    for (let i = 0; i < 16; i++) words[i] = view.getUint32(offset + i * 4)
    for (let i = 16; i < 80; i++) {
      words[i] = rotate(words[i - 3] ^ words[i - 8] ^ words[i - 14] ^ words[i - 16], 1)
    }
    let [a, b, c, d, e] = state
    for (let i = 0; i < 80; i++) {
      const mix = i < 20 ? (b & c) | (~b & d)
        : i >= 40 && i < 60 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d
      const next = rotate(a, 5) + mix + e + words[i] + constants[Math.floor(i / 20)]
      e = d
      d = c
      c = rotate(b, 30)
      b = a
      a = next >>> 0
    }
    const block = [a, b, c, d, e]
    state.forEach((value, i) => { state[i] = value + block[i] })
  }
  const digest = new DataView(new ArrayBuffer(20))
  state.forEach((word, i) => digest.setUint32(4 * i, word))
  return new Uint8Array(digest.buffer)
}
