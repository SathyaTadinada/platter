import { CantAlone } from '../../lib/cloud'
import { statusOf, whyNot } from '../../lib/cloudApi'

// wrong: what a 401 means here, when it isn't that this device was signed out
export function explain(e: unknown, wrong?: string): string | null {
  // the passkey prompt was closed
  if (e instanceof Error && e.name === 'NotAllowedError') return null
  if (e instanceof Error && e.name === 'InvalidStateError') return 'This device already has a passkey for your account.'
  if (e instanceof CantAlone) return 'That passkey can’t sign in without Discogs in this browser.'
  return wrong && statusOf(e) === 401 ? wrong : whyNot(e)
}

// Set when this browser has just made the account, so a passkey can be offered once
export const created = { now: false }

// Does something on the account page, which says so if it fails
export type Attempt = (task: () => Promise<unknown>) => Promise<void>
