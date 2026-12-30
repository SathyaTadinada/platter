import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'
import { LOGO, qr } from './qr'

// drawn 4 pixels to a square, with the light edge a reader looks for
function draw(grid: boolean[][]) {
  const size = (grid.length + 8) * 4
  const data = new Uint8ClampedArray(size * size * 4).fill(255)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (grid[Math.floor(y / 4) - 4]?.[Math.floor(x / 4) - 4]) data.fill(0, (y * size + x) * 4, (y * size + x) * 4 + 3)
    }
  }
  return { data, width: size, height: size, colorSpace: 'srgb' } as ImageData
}

it('can be read back, at every size', async () => {
  const wasm = readFileSync('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm')
  prepareZXingModule({ overrides: { wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer } })
  for (const length of [14, 26, 42, 56, 84, 106]) {
    const text = 'https://platter.tadinada.com/guest#'.padEnd(length, 'aZ9_-x').slice(0, length)
    const [hit] = await readBarcodes(draw(qr(text)!), { formats: ['QRCode'] })
    expect(hit?.text).toBe(text)
    expect(hit.ecLevel).toBe('M')
  }
  // with a logo over the middle, whether a camera takes it for dark or light. A guest link is 57 long, or
  // about 75 on a preview.
  for (const length of [57, 75]) {
    for (const dark of [true, false]) {
      const grid = qr('x'.repeat(length))!
      const from = (grid.length - LOGO) / 2
      for (let y = from; y < from + LOGO; y++) grid[y].fill(dark, from, from + LOGO)
      const [hit] = await readBarcodes(draw(grid), { formats: ['QRCode'] })
      expect(hit?.text).toBe('x'.repeat(length))
    }
  }
  expect(qr('x'.repeat(107))).toBeNull()
})
