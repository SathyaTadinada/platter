import { getProfile, forgetProfile } from '../api/discogs/endpoints'
import type { UserProfile } from '../api/discogs/types'
import { keep, lastKept } from '../db/kept'
import { useSignedIn } from './session'
import { useAsync } from './useAsync'
import { createVersion } from './version'

const profile = createVersion()
export const useDiscogsProfileVersion = profile.useVersion

// Your own profile on Discogs: the picture and the currency
export function useProfile() {
  const { client, username } = useSignedIn()
  const version = profile.useVersion()
  const key = `profile ${username}`
  const { data } = useAsync(async () => {
    const found = await getProfile(client, username)
    keep(key, found)
    return found
  }, [client, username, version])
  return data ?? lastKept<UserProfile>(key)
}

// Off to Discogs to change the picture: each time they're back in the next while, it's looked up again
const CHANGING_FOR = 15 * 60_000
let stopWatching = () => {}

export function watchForNewPicture(username: string) {
  stopWatching()
  const until = Date.now() + CHANGING_FOR
  const back = async () => {
    if (document.visibilityState !== 'visible') return
    if (Date.now() > until) return stopWatching()
    await forgetProfile(username)
    profile.bump()
  }
  document.addEventListener('visibilitychange', back)
  stopWatching = () => document.removeEventListener('visibilitychange', back)
}
