import { shortGrade } from './format'

// What Discogs' guide says about each condition, cut down to a line:
// https://support.discogs.com/hc/en-us/articles/360001566193-How-To-Grade-Items
// It describes G+ and G together, and F and P, and leaves out No Cover, so what sets those apart is ours.
const MEDIA: Record<string, string> = {
  M: 'Perfect in every way, and never played',
  NM: 'Nearly perfect, with no obvious signs of wear',
  'VG+': 'Slight scuffs that don’t affect the sound',
  VG: 'Light scratches, with noise in soft passages',
  'G+': 'Scratched and noisy, but plays without skipping',
  G: 'Heavily worn and noisy, but still doesn’t skip',
  F: 'Cracked or badly warped, and skips or repeats',
  P: 'Badly damaged, and may not play at all',
}

const SLEEVE: Record<string, string> = {
  M: 'Perfect in every way',
  NM: 'No creases, folds, split seams, or cut-outs',
  'VG+': 'Slight wear, bent corners, or a small split',
  VG: 'More wear, or some writing, tape, or stickers',
  'G+': 'Split seams, with tape, writing, or ring wear',
  G: 'Large splits and heavy wear, but still intact',
  F: 'Water damaged, or split on all three seams',
  P: 'Falling apart, and barely holds the record',
  Generic: 'A plain or standard company sleeve',
  'No Cover': 'The record has no sleeve',
}

// "Near Mint (NM or M-)" is NM
const gradeIn = (option: string) => {
  const short = shortGrade(option)
  return short !== option && short in MEDIA ? short : undefined
}

export type Grade = { value: string; meaning?: string }

// A dropdown's options with what they mean, when it's a condition. Undefined for any other dropdown.
export function gradesOf(field: string, options: string[]): Grade[] | undefined {
  if (!options.some(gradeIn)) return undefined
  const words = /sleeve|cover|jacket/i.test(field) ? SLEEVE : MEDIA
  return options.map((value) => ({ value, meaning: words[gradeIn(value) ?? value] }))
}
