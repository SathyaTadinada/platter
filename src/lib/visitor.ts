import { readPref, writePref } from './prefs'

// Who this browser is where there's no account to go by: whoever reserved a gift on a profile. Only Platter's
// server sees it, which keeps a fingerprint of it.
const KEY = 'platter.visitor'
let token: string | null = null // for the visit, where storage is blocked

export function visitorToken(): string {
  token = readPref(KEY) ?? token
  if (!token) {
    token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '')
    writePref(KEY, token)
  }
  return token
}
