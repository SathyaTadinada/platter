import type { DiscogsClient } from '../../api/discogs/client'
import type { SearchResult } from '../../api/discogs/types'
import { db, type LibraryItem } from '../../db/db'
import { rememberBarcode, releasesWithBarcode } from '../../lib/barcodes'
import { housemateCopies } from '../../lib/household'
import { lookupBarcode } from '../../lib/lookup'

type Found = {
  results: SearchResult[] // what Discogs has with this barcode, when it had to be asked
  copies: LibraryItem[]
  pressings: LibraryItem[] // yours of the same album, when there's no copy
}

// The copies in the house of the record with this barcode
export async function findCopies(client: DiscogsClient, barcode: string): Promise<Found> {
  // a barcode seen before can be matched to the collection without asking Discogs
  const known = await releasesWithBarcode(barcode)
  const mine = known.length ? await db.collection.where('releaseId').anyOf(known).toArray() : []
  // a housemate's record, when it isn't one of yours
  const theirs = mine.length ? mine : await housemateCopies('releaseId', known)
  if (theirs.length) return { results: [], copies: theirs, pressings: [] }

  const lookup = await lookupBarcode(client, barcode)
  const results = 'results' in lookup ? lookup.results : []
  const ids = results.map((r) => r.id)
  await rememberBarcode(barcode, ids)
  const own = await db.collection.where('releaseId').anyOf(ids).toArray()
  const copies = own.length ? own : await housemateCopies('releaseId', ids)
  // barcodes differ between pressings, so the record in hand may be another pressing of an
  // album that's in the collection
  const masters = results.map((r) => r.master_id).filter((m): m is number => Boolean(m))
  const pressings = copies.length || !masters.length ? [] : await db.collection.where('masterId').anyOf(masters).toArray()
  return { results, copies, pressings }
}
