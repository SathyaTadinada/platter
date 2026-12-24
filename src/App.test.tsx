import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { eventually } from '../tests/helpers'
import App from './App'
import { db } from './db/db'

it('says so when it can’t open, rather than loading forever', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(db.session, 'get').mockRejectedValue(new Error('No room left'))
  vi.spyOn(db.session, 'toArray').mockRejectedValue(new Error('No room left'))
  const host = document.createElement('div')
  const root = createRoot(host)
  await act(async () => root.render(<App />))
  await eventually(() => expect(host.textContent).toContain('No room left'))
  expect(host.querySelector('button')?.textContent).toBe('Try again')
  await act(async () => root.unmount())
})
