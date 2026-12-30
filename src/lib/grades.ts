// What each condition means, in short, going by Discogs' own guide (the Goldmine standard):
// https://support.discogs.com/hc/en-us/articles/360001566193-How-To-Grade-Items
// It describes G+ and G together, and F and P.
const MEDIA: Record<string, string> = {
  M: 'Perfect, and never played',
  NM: 'Looks and sounds new',
  'VG+': 'Light marks that don’t affect the sound',
  VG: 'Light scratches you can hear in the quiet parts',
  'G+': 'Scratched and noisy, but doesn’t skip',
  G: 'Heavy wear and constant noise, but doesn’t skip',
  F: 'Damaged, and skips or repeats',
  P: 'Cracked or badly warped, and may not play at all',
}

const SLEEVE: Record<string, string> = {
  M: 'Perfect, with no wear at all',
  NM: 'Looks new, with no creases or split seams',
  'VG+': 'A little wear, like a bent corner or a small split',
  VG: 'More wear, or some writing, tape, or stickers',
  'G+': 'Split seams, with ring wear, writing, or tape',
  G: 'Big splits and heavy wear, but holds together',
  F: 'Badly torn, stained, or water damaged',
  P: 'Falling apart, and barely holds the record',
  Generic: 'A plain or company sleeve, not made for this release',
}

// "Near Mint (NM or M-)" is "Near Mint" and "NM"
const parse = (option: string) => {
  const m = /^(.*?) \(([^)\s]+)(?: or [^)]+)?\)$/.exec(option)
  return m && m[2] in MEDIA ? { name: m[1], grade: m[2] } : undefined
}

export type Grade = { value: string; name: string; short?: string; meaning?: string }

// A dropdown's options with what they mean, when it's a condition. Undefined for any other dropdown.
export function gradesOf(field: string, options: string[]): Grade[] | undefined {
  if (!options.some(parse)) return undefined
  const words = /sleeve|cover|jacket/i.test(field) ? SLEEVE : MEDIA
  return options.map((value) => {
    const g = parse(value)
    return { value, name: g?.name ?? value, short: g?.grade, meaning: words[g?.grade ?? value] }
  })
}
