import { expect, it } from 'vitest'
import { gradesOf } from './grades'

it('explains conditions, and leaves other dropdowns alone', () => {
  const options = ['Generic', 'Near Mint (NM or M-)', 'Very Good Plus (VG+)', 'Mine']
  const sleeve = gradesOf('Sleeve Condition', options)!
  expect(sleeve.map((g) => [g.name, g.short, Boolean(g.meaning)])).toEqual([
    ['Generic', undefined, true],
    ['Near Mint', 'NM', true],
    ['Very Good Plus', 'VG+', true],
    ['Mine', undefined, false],
  ])
  expect(gradesOf('Media Condition', options)![1].meaning).not.toBe(sleeve[1].meaning)
  expect(gradesOf('Shelf', ['Left (A)', 'Right (B)'])).toBeUndefined()
})
