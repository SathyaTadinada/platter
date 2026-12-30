// QR codes for short links, as squares to draw. Only what those need: bytes, error correction M (15% can be
// covered or smudged), and sizes 1 to 6, which hold up to 106 characters.

// squares across the middle a logo can cover, few enough for the code to be read without them
export const LOGO = 7

// by size: blocks, data bytes in each, and error correction bytes in each
const SIZES = [
  [1, 16, 10],
  [1, 28, 16],
  [1, 44, 26],
  [2, 32, 18],
  [2, 43, 24],
  [4, 27, 16],
]

// multiplying in GF(256), as the error correction does
const EXP: number[] = []
const LOG: number[] = []
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x
  LOG[x] = i
  x = x & 128 ? (x << 1) ^ 0x11d : x << 1
}
const times = (a: number, b: number) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0)

function correction(data: number[], n: number): number[] {
  let poly = [1]
  for (let i = 0; i < n; i++) poly = [...poly, 0].map((c, j) => c ^ (j ? times(poly[j - 1], EXP[i]) : 0))
  const rest = [...data, ...Array<number>(n).fill(0)]
  for (let i = 0; i < data.length; i++) {
    const by = rest[i]
    if (by) poly.forEach((c, j) => (rest[i + j] ^= times(c, by)))
  }
  return rest.slice(data.length)
}

function bytesFor(text: number[], [blocks, size, ec]: number[]): number[] {
  const bits: number[] = []
  const put = (value: number, n: number) => {
    for (let i = n - 1; i >= 0; i--) bits.push((value >> i) & 1)
  }
  put(4, 4) // bytes
  put(text.length, 8)
  text.forEach((b) => put(b, 8))
  put(0, Math.min(4, blocks * size * 8 - bits.length))
  while (bits.length % 8) bits.push(0)
  for (let pad = 0xec; bits.length < blocks * size * 8; pad ^= 0xec ^ 0x11) put(pad, 8)
  const data = Array.from({ length: blocks }, (_, b) =>
    Array.from({ length: size }, (_, i) => parseInt(bits.slice((b * size + i) * 8, (b * size + i + 1) * 8).join(''), 2)),
  )
  const extra = data.map((d) => correction(d, ec))
  // a byte from each block in turn
  const across = (list: number[][]) => list[0].flatMap((_, i) => list.map((d) => d[i]))
  return [...across(data), ...across(extra)]
}

const MASKS = [
  (r: number, c: number) => (r + c) % 2,
  (r: number) => r % 2,
  (_: number, c: number) => c % 3,
  (r: number, c: number) => (r + c) % 3,
  (r: number, c: number) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2,
  (r: number, c: number) => ((r * c) % 2) + ((r * c) % 3),
  (r: number, c: number) => (((r * c) % 2) + ((r * c) % 3)) % 2,
  (r: number, c: number) => (((r + c) % 2) + ((r * c) % 3)) % 2,
]

// How hard a pattern would be to read: long runs, solid squares, shapes like a corner's, and too much of one color
function trouble(grid: boolean[][]): number {
  const n = grid.length
  const lines = [...grid, ...grid.map((_, c) => grid.map((row) => row[c]))].map((l) => l.map(Number).join(''))
  let sum = 0
  for (const l of lines) {
    for (const run of l.match(/0{5,}|1{5,}/g) ?? []) sum += run.length - 2
    sum += 40 * (l.match(/(?=10111010000|00001011101)/g) ?? []).length
  }
  for (let r = 1; r < n; r++) {
    for (let c = 1; c < n; c++) {
      if (grid[r][c] === grid[r - 1][c] && grid[r][c] === grid[r][c - 1] && grid[r][c] === grid[r - 1][c - 1]) sum += 3
    }
  }
  const dark = grid.flat().filter(Boolean).length / (n * n)
  return sum + 10 * Math.floor(Math.abs(dark - 0.5) * 20)
}

// Rows of dark (true) and light squares, or null when the text is too long
export function qr(text: string): boolean[][] | null {
  const input = [...new TextEncoder().encode(text)]
  const size = SIZES.findIndex(([blocks, each]) => input.length + 2 <= blocks * each)
  if (size < 0) return null
  const n = 21 + size * 4
  const grid: (boolean | undefined)[][] = Array.from({ length: n }, () => Array<boolean | undefined>(n).fill(undefined))

  // the three corners, with a light edge
  for (const [top, left] of [
    [0, 0],
    [0, n - 7],
    [n - 7, 0],
  ]) {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        if (grid[top + r] === undefined || left + c < 0 || left + c >= n) continue
        const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3))
        grid[top + r][left + c] = ring !== 2 && ring < 4
      }
    }
  }
  // the small square near the fourth
  if (size) {
    for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) grid[n - 7 + r][n - 7 + c] = Math.max(Math.abs(r), Math.abs(c)) !== 1
  }
  for (let i = 8; i < n - 8; i++) grid[6][i] = grid[i][6] = i % 2 === 0

  // where it says which mask it uses, twice
  const format = (mask: number) => {
    let rest = mask << 10 // M is 00
    for (let i = 14; i >= 10; i--) if ((rest >> i) & 1) rest ^= 0x537 << (i - 10)
    const all = ((mask << 10) | rest) ^ 0x5412
    for (let i = 0; i < 15; i++) {
      const on = Boolean((all >> i) & 1)
      grid[i < 6 ? i : i < 8 ? i + 1 : n - 15 + i][8] = on
      grid[8][i < 8 ? n - 1 - i : i < 9 ? 7 : 14 - i] = on
    }
    grid[n - 8][8] = true
  }
  format(0)

  // the bytes, in pairs of columns from the right, up and down in turn
  const bits = bytesFor(input, SIZES[size]).flatMap((b) => Array.from({ length: 8 }, (_, i) => (b >> (7 - i)) & 1))
  const cells: [number, number][] = []
  for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right--
    for (let i = 0; i < n; i++) {
      const r = up ? n - 1 - i : i
      for (const c of [right, right - 1]) if (grid[r][c] === undefined) cells.push([r, c])
    }
  }
  const masked = MASKS.map((mask, m) => {
    format(m)
    cells.forEach(([r, c], i) => (grid[r][c] = Boolean(bits[i]) !== (mask(r, c) === 0)))
    return grid.map((row) => row.map(Boolean))
  })
  const scores = masked.map(trouble)
  return masked[scores.indexOf(Math.min(...scores))]
}
