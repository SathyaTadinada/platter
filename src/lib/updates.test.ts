import { beforeEach, expect, it, vi } from 'vitest'

let shown: DocumentVisibilityState = 'visible'
Object.defineProperty(document, 'visibilityState', { get: () => shown })
const show = (s: DocumentVisibilityState) => {
  shown = s
  document.dispatchEvent(new Event('visibilitychange'))
}
const away = (minutes: number) => {
  show('hidden')
  vi.advanceTimersByTime(minutes * 60_000)
  show('visible')
}

let reload: ReturnType<typeof vi.fn<() => void>>
async function start() {
  vi.resetModules()
  const [updates, task] = await Promise.all([import('./updates'), import('./task')])
  reload = vi.fn<() => void>()
  updates.watchForReload(reload)
  return { ...updates, ...task }
}

beforeEach(() => {
  vi.useFakeTimers()
  document.body.innerHTML = '<input>'
  history.replaceState(null, '', '/')
})

it('reloads into a new version on coming back after a while, and only then', async () => {
  const { updateReady } = await start()
  away(10)
  expect(reload).not.toHaveBeenCalled() // nothing new
  updateReady()
  expect(reload).not.toHaveBeenCalled()
  away(1)
  expect(reload).not.toHaveBeenCalled()
  away(10)
  expect(reload).toHaveBeenCalledTimes(1)
})

it('leaves a page with something typed on it alone', async () => {
  const { updateReady } = await start()
  updateReady()
  document.querySelector('input')!.dispatchEvent(new Event('input', { bubbles: true }))
  away(10)
  expect(reload).not.toHaveBeenCalled()
  history.replaceState(null, '', '/stats')
  away(10)
  expect(reload).toHaveBeenCalledTimes(1)
})

it('waits for an open sheet and for records being added', async () => {
  const { updateReady, holdBackground } = await start()
  updateReady()
  document.body.innerHTML = '<dialog open></dialog>'
  away(10)
  document.body.innerHTML = ''
  const release = holdBackground()
  away(10)
  expect(reload).not.toHaveBeenCalled()
  release()
  away(10)
  expect(reload).toHaveBeenCalledTimes(1)
})
