// What each condition means, in short. Discogs grades records and sleeves on the same scale.
const MEDIA: Record<string, string> = {
  M: 'Never played, often still sealed',
  NM: 'Looks and sounds new',
  'VG+': 'Light marks that barely affect the sound',
  VG: 'Light scratches and some surface noise',
  'G+': 'Worn and noisy, but plays without skipping',
  G: 'Heavy wear and noise throughout',
  F: 'Badly scratched, and may skip',
  P: 'Cracked, badly warped, or won’t play through',
}

const SLEEVE: Record<string, string> = {
  M: 'No wear at all',
  NM: 'Almost no wear, with no creases or splits',
  'VG+': 'Slight wear on the edges or corners',
  VG: 'Some ring wear, creases, or writing',
  'G+': 'Clear wear, with seams starting to split',
  G: 'Split seams, tape, or heavy writing',
  F: 'Torn or stained, but in one piece',
  P: 'Falling apart',
  Generic: 'A plain sleeve, not the original',
  'No Cover': 'No sleeve with it',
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
