import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { eventually } from '../../tests/helpers'
import { useEdits } from './useEdits'

it('keeps both of two quick changes, and drops one that fails', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  let saved: string[] = []
  let edit!: ReturnType<typeof useEdits<string[]>>
  const save = vi.fn(async (next: string[]) => {
    await new Promise((r) => setTimeout(r, 5))
    if (next.includes('bad')) throw new Error('No luck')
    saved = next
    root.render(<Harness />)
  })
  const Harness = () => ((edit = useEdits(saved, save)), null)
  const root = createRoot(document.createElement('div'))
  await act(async () => root.render(<Harness />))
  await act(() => Promise.all([edit((l) => [...l, 'a']), edit((l) => [...l, 'b'])]))
  await eventually(() => expect(saved).toEqual(['a', 'b']))
  await act(() => expect(edit((l) => [...l, 'bad'])).rejects.toThrow('No luck'))
  await act(() => edit((l) => [...l, 'c']))
  expect(saved).toEqual(['a', 'b', 'c'])
  await act(async () => root.unmount())
  vi.unstubAllGlobals()
})
