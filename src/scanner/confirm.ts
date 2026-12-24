const NEEDED = 2
const WINDOW = 1500 // ms

// Accepts a code once it has been read twice within a short window. Reads
// don't need to be back to back, which matters when only some frames are sharp.
export class ReadConfirmer {
  private hits: { code: string; at: number }[] = []

  push(code: string | null, now: number): string | null {
    this.hits = this.hits.filter((h) => now - h.at < WINDOW)
    if (!code) return null
    this.hits.push({ code, at: now })
    const count = this.hits.filter((h) => h.code === code).length
    return count >= NEEDED ? code : null
  }

  reset() {
    this.hits = []
  }
}
