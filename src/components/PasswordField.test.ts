import { describe, expect, it } from 'vitest'
import { newPasswordReady } from './PasswordField'

describe('password strength', () => {
  it('needs the two entries to match before it can be saved', () => {
    expect(newPasswordReady('long enough', 'long enough')).toBe(true)
    expect(newPasswordReady('long enough', 'long enoug')).toBe(false)
    expect(newPasswordReady('short', 'short')).toBe(false)
  })
})
