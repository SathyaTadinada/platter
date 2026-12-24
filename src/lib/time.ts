import { plural } from './format'

// YYYY-MM-DD in local time
export const localDate = (t: number) => {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// The day a record was added, where you are: Discogs gives its own time zone's, which can be a day
// (and at New Year, a year) off
export const dayAdded = (i: { dateAdded: string }) => localDate(Date.parse(i.dateAdded))

export function timeAgo(ts: number, now = Date.now()): string {
  const s = Math.round((now - ts) / 1000)
  if (s < 60) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} hr ago`
  const d = Math.round(h / 24)
  return `${plural(d, 'day')} ago`
}

// for "Busiest day: Fridays", by Date.getDay()
export const DAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays']

// "Oct 14, 2026" from "2026-10-14"
export const formatDay = (iso: string) =>
  new Date(`${iso}T12:00`).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })

// For play dates: "today", "yesterday", "5 days ago", then a plain date
export function dayAgo(ts: number, now = Date.now()): string {
  const start = (t: number) => new Date(new Date(t).toDateString()).getTime()
  const days = Math.round((start(now) - start(ts)) / 86_400_000)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 30) return `${days} days ago`
  const d = new Date(ts)
  const sameYear = d.getFullYear() === new Date(now).getFullYear()
  return d.toLocaleDateString(undefined, sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', year: 'numeric' })
}
