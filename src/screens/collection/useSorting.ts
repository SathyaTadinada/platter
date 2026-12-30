import { useMemo } from 'react'
import type { LibraryItem } from '../../db/db'
import { useListening } from '../../hooks/plays'
import { usePriceBasis } from '../../hooks/priceBasis'
import { useCurrency, useFreshPrices } from '../../hooks/prices'
import { fieldId, type FieldMatch } from '../../lib/fields'
import { plural } from '../../lib/format'
import type { SortContext, SortKey } from '../../lib/library'
import { dayAgo } from '../../lib/time'
import { formatMoney, parseMoney, valueOf } from '../../lib/value'

// What records are sorted by, and the note under each one
export function useSorting(sort: SortKey, matches: FieldMatch[] | null) {
  const currency = useCurrency()
  const media = fieldId(matches, 'mediaCondition')
  const location = fieldId(matches, 'location')
  const paid = fieldId(matches, 'purchasePrice')
  const basis = usePriceBasis()
  const listened = useListening()
  // prices only matter when sorting by value, or by what was paid (to set it beside today's)
  const byValue = sort === 'value' || sort === 'paid'
  const prices = useFreshPrices(byValue ? currency : undefined)

  const ctx = useMemo<SortContext>(() => {
    const byInstance = new Map(listened && [...listened.rows, ...listened.theirs].map((r) => [r.item.instanceId, r]))
    return {
      value: prices ? (i) => valueOf(prices.get(i.releaseId), media ? i.fields[media] : undefined, basis)?.amount : undefined,
      money: currency ? (n) => formatMoney(n, currency, { whole: true }) : undefined,
      plays: (i) => byInstance.get(i.instanceId)?.count ?? 0,
      lastPlayed: (i) => byInstance.get(i.instanceId)?.last,
      location: location !== undefined ? (i) => i.fields[location] : undefined,
      paid: paid !== undefined ? (i) => parseMoney(i.fields[paid]) : undefined,
    }
  }, [prices, currency, media, listened, location, paid, basis])

  const amountOf = sort === 'paid' ? ctx.paid : sort === 'value' ? ctx.value : undefined

  // a short note under each record for sorts where it helps
  const noteOf = (i: LibraryItem) => {
    if (sort === 'label') return [i.label, i.catno].filter(Boolean).join(' · ')
    if (sort === 'plays') {
      const n = ctx.plays?.(i)
      return n ? plural(n, 'play') : undefined
    }
    if (sort === 'played') {
      const t = ctx.lastPlayed?.(i)
      return t ? dayAgo(t) : undefined
    }
    const amount = amountOf?.(i)
    return amount === undefined || !currency ? undefined : formatMoney(amount, currency)
  }

  // beside what was paid, what it's worth now
  const nowOf = (i: LibraryItem) => {
    const value = sort === 'paid' ? ctx.value?.(i) : undefined
    return value === undefined || !currency ? undefined : `now ${formatMoney(value, currency)}`
  }

  // under a price band's heading, what its records came to and how many there are
  const totalOf = (items: LibraryItem[]) => {
    if (!amountOf || !currency) return undefined
    const amounts = items.map(amountOf).filter((n): n is number => n !== undefined)
    const records = plural(items.length, 'record')
    if (!amounts.length) return records
    const total = amounts.reduce((a, b) => a + b, 0)
    return `${formatMoney(total, currency, { whole: true })} · ${records}`
  }

  return { ctx, currency, prices: byValue ? prices : undefined, hasPaid: paid !== undefined, noteOf, nowOf, totalOf }
}
