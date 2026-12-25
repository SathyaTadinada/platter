import { expect, it } from 'vitest'
import { testDB } from '../tests/d1'
import { discogsSignIn } from './account'
import worker from './index'

it('answers a refused action with its reason, not a server error', async () => {
  const d1 = testDB()
  const { device } = await discogsSignIn(d1, { id: 1, username: 'ana' }, true, 1)
  const req = new Request('https://platter.test/api/sync/follow', {
    method: 'POST',
    headers: { Origin: 'https://platter.test', 'Content-Type': 'application/json' },
    body: JSON.stringify({ device, username: 'nobody' }),
  })
  const res = await worker.fetch(req, { DB: d1 } as unknown as Parameters<typeof worker.fetch>[1])
  expect(res.status).toBe(404)
  expect(await res.json()).toHaveProperty('error')
})
