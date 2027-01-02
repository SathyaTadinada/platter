import { expect, it } from 'vitest'
import { gradesOf } from './grades'

it('explains conditions, and leaves other dropdowns alone', () => {
  const options = ['Generic', 'Near Mint (NM or M-)', 'Very Good Plus (VG+)', 'Mine']
  const sleeve = gradesOf('Sleeve Condition', options)!
  expect(sleeve.map((g) => [g.value, Boolean(g.meaning)])).toEqual([
    ['Generic', true],
    ['Near Mint (NM or M-)', true],
    ['Very Good Plus (VG+)', true],
    ['Mine', false],
  ])
  expect(gradesOf('Media Condition', options)![1].meaning).not.toBe(sleeve[1].meaning)
  expect(gradesOf('Shelf', ['Left (A)', 'Right (B)'])).toBeUndefined()
})
