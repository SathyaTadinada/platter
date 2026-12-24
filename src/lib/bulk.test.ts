import { describe, expect, it, vi } from 'vitest'
import { applyFields, runBulk } from './bulk'

describe('runBulk', () => {
  it('keeps going after a failure and reports progress', async () => {
    const progress: number[] = []
    const r = await runBulk(
      [1, 2, 3],
      async (n) => {
        if (n === 2) throw new Error('nope')
      },
      (d) => progress.push(d),
    )
    expect(r.done).toEqual([1, 3])
    expect(r.failed).toEqual([{ item: 2, error: 'nope' }])
    expect(progress).toEqual([1, 2, 3])
  })

  it('stops when asked', async () => {
    let stop = false
    const r = await runBulk(
      [1, 2, 3],
      async () => (stop = true),
      undefined,
      () => stop,
    )
    expect(r.done).toEqual([1])
  })
})

describe('applyFields', () => {
  it('writes only what differs, and saves it', async () => {
    const writes: [number, string][] = []
    const save = vi.fn(async () => {})
    const write = async (id: number, v: string) => writes.push([id, v])
    const fields = { 1: 'Near Mint (NM or M-)', 2: 'Very Good (VG)', 3: 'Original pressing', 5: 'Shelf A' }
    const changes = { 1: 'Near Mint (NM or M-)', 2: 'Near Mint (NM or M-)', 4: 'Shelf B', 5: '' }
    expect(await applyFields(fields, changes, write, save)).toBe(true)
    expect(writes).toEqual([
      [2, 'Near Mint (NM or M-)'],
      [4, 'Shelf B'],
      [5, ''],
    ])
    expect(save.mock.calls).toEqual([[{ 2: 'Near Mint (NM or M-)', 4: 'Shelf B', 5: '' }]])
  })

  it('does nothing for a record that already matches', async () => {
    const write = vi.fn()
    const save = vi.fn()
    expect(await applyFields({ 1: 'Mint (M)' }, { 1: 'Mint (M)' }, write, save)).toBe(false)
    expect(write).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
  })

  it('saves the ones that went through when a later one fails', async () => {
    const write = vi.fn(async (id: number) => {
      if (id === 2) throw new Error('No luck')
    })
    const save = vi.fn(async () => {})
    await expect(applyFields({}, { 1: 'a', 2: 'b', 3: 'c' }, write, save)).rejects.toThrow('No luck')
    expect(save.mock.calls).toEqual([[{ 1: 'a' }]])
  })
})
