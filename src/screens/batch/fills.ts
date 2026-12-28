import type { CollectionField } from '../../api/discogs/types'
import type { QueueItem } from '../../db/db'
import { andList, shortGrade } from '../../lib/format'

// What a copy gets from an import or someone's profile, a line each: "Adds Notes and rating", or
// "Changes Media Condition from VG to M"
export function fillLines(item: QueueItem, fields: CollectionField[]): string[] {
  const { fields: next = {}, rating, was } = item
  const fieldOf = (id: string) => fields.find((f) => f.id === Number(id))
  const name = (id: string) => fieldOf(id)?.name ?? 'a field'
  // grades read shorter as VG+ than as Very Good Plus (VG+); typed text goes in quotes
  const value = (id: string, v: string) => (fieldOf(id)?.type === 'dropdown' ? shortGrade(v) : `“${v}”`)

  const replaced = Object.entries(was?.fields ?? {})
  const added = Object.keys(next)
    .filter((id) => !(id in (was?.fields ?? {})))
    .map(name)
  if (rating && !was?.rating) added.push('rating')

  const lines = replaced.map(([id, old]) => `Changes ${name(id)} from ${value(id, old)} to ${value(id, next[Number(id)])}`)
  if (rating && was?.rating) lines.push(`Changes rating from ${was.rating} to ${rating} stars`)
  return added.length ? [`Adds ${andList(added)}`, ...lines] : lines
}
