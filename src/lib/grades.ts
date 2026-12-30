// What each condition means, in short. Discogs grades records and sleeves on the same scale.
const MEDIA: Record<string, string> = {
  M: 'Never played, and may still be sealed',
  NM: 'Looks and sounds new',
  'VG+': 'A few light marks, but still sounds great',
  VG: 'Scratches you can hear in the quiet parts',
  'G+': 'Noisy, but plays without skipping',
  G: 'Very noisy, but still plays through',
  F: 'Badly scratched, and probably skips',
  P: 'Cracked, badly warped, or won’t play through',
}

const SLEEVE: Record<string, string> = {
  M: 'No wear at all',
  NM: 'Looks new, with no creases or splits',
  'VG+': 'A little wear on the edges or corners',
  VG: 'Some ring wear, creases, or writing',
  'G+': 'Worn, with seams starting to split',
  G: 'Split seams, tape, or heavy writing',
  F: 'Torn or stained, but in one piece',
  P: 'Falling apart',
  Generic: 'A plain sleeve, not the original',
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
