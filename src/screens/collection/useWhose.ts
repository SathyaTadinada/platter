import { useMemo } from 'react'
import type { LibraryItem } from '../../db/db'
import { useHousehold } from '../../hooks/household'
import type { useLibrary } from '../../hooks/library'
import { useSignedIn } from '../../hooks/session'
import { recordsOf, whoHas } from '../../lib/household'
import { oneOfEach, type LibraryQuery } from '../../lib/library'

// Whose records show: yours, with your housemates' beside them, or one person's
export function useWhose(library: ReturnType<typeof useLibrary>, query: LibraryQuery) {
  const me = useSignedIn().username.toLowerCase()
  const { others, items: theirs, owners } = useHousehold()
  const together = others.length > 0
  // a crate is one of yours, so with one picked only yours count
  const asked = query.filters.folder !== undefined ? me : query.whose?.toLowerCase()
  const whose = together && (asked === me || others.some((m) => m.username === asked)) ? asked : undefined

  const items = useMemo(() => library && recordsOf(library.items, theirs, whose, me), [library, theirs, whose, me])
  const total = useMemo(() => oneOfEach(items ?? []).shown.length, [items])
  // how many each choice in the household menu shows
  const counts = useMemo(
    () =>
      library && together
        ? [undefined, me, ...others.map((m) => m.username)].map((w) => oneOfEach(recordsOf(library.items, theirs, w, me)).shown.length)
        : undefined,
    [library, theirs, others, together, me],
  )
  const yours = useMemo(() => new Set(library?.items.map((i) => i.releaseId)), [library])
  // with everyone's together, whose it is
  const ownerOf = (i: LibraryItem) => (whose || !together ? undefined : whoHas(yours.has(i.releaseId), owners(i.releaseId).same))

  return { me, others, together, whose, items, total, counts, ownerOf }
}
