import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Section } from '../../../worker/profile'
import { statusOf, whyNot, type Gifts, type ProfileHead } from '../../lib/cloudApi'
import type { SortKey } from '../../lib/library'
import { rememberPage, savedPage } from '../../lib/nav'
import { arrangeShelf, type ProfileItem } from '../../lib/profile'
import { useCloud } from '../../hooks/cloud'

export type Row = { key: string; value: string }

// The rows of one section. They're kept with the section they came from: right after switching tabs, the
// old one's are still here, and a summary can't be drawn from a list of records.
// pages: how many of its pages they came from. more: the last row's key, when there's another page after it
type Loaded = { section: Section; rows: Row[]; pages: number; more: string | null }

type Order = { text: string; sort: SortKey; reversed: boolean }
const NEWEST: Order = { text: '', sort: 'added', reversed: false }

// what coming back to a profile finds as it was left
type Kept = { head: ProfileHead; section: Section | null; loaded: Loaded | null; order: Order; gifts: Gifts | null }

// What someone's devices have published: who they are, and one section at a time, a page at a time
export function usePublished(username: string) {
  const { reader } = useCloud()
  const [saved] = useState(() => savedPage<Kept>())
  const [head, setHead] = useState<ProfileHead | null>(saved?.head ?? null)
  const [missing, setMissing] = useState(false)
  const [section, setSection] = useState<Section | null>(saved?.section ?? null)
  const [loaded, setLoaded] = useState<Loaded | null>(saved?.loaded ?? null)
  const [order, setOrder] = useState(saved?.order ?? NEWEST)
  // while reserving any (see useGifts)
  const [gifts, setGifts] = useState<Gifts | null>(saved?.gifts ?? null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (head) rememberPage({ head, section, loaded, order, gifts } satisfies Kept)
  }, [head, section, loaded, order, gifts])

  const loadHead = useCallback(async () => {
    try {
      const h = await reader.profile(username)
      setHead(h)
      setSection((now) => (now && h.sections.includes(now) ? now : (h.sections[0] ?? null)))
    } catch (e) {
      if (statusOf(e) === 404) setMissing(true)
      else if (!saved) setError(`Couldn’t load this profile. ${whyNot(e)}`)
    }
  }, [reader, username, saved])
  useEffect(() => {
    setMissing(false)
    void loadHead()
  }, [loadHead])

  const wanted = useRef(section)
  wanted.current = section
  const load = useCallback(
    async (after?: string) => {
      if (!section) return
      setLoading(true)
      setError(null)
      try {
        const page = await reader.profileRows(username, section, after)
        if (wanted.current !== section) return // another tab was picked meanwhile
        const more = page.more ? page.rows.at(-1)!.key : null
        setLoaded((old) =>
          after && old?.section === section
            ? { section, rows: [...old.rows, ...page.rows], pages: old.pages + 1, more }
            : { section, rows: page.rows, pages: 1, more },
        )
      } catch (e) {
        if (wanted.current !== section) return
        setError(`Couldn’t load ${after ? 'the rest' : 'this'}. ${whyNot(e)}`)
        if (statusOf(e) === 404) void loadHead() // it's changed who it's for, or gone
      } finally {
        if (wanted.current === section) setLoading(false)
      }
    },
    [reader, username, section, loadHead],
  )

  // a list that was loaded further than its first page is left alone on the way back to it, since
  // starting it over would lose the place
  const kept = useRef(saved?.loaded && saved.loaded.pages > 1 ? saved.loaded.section : null)
  useEffect(() => {
    if (kept.current !== section) void load()
  }, [load, section])

  function show(next: Section) {
    kept.current = null
    setSection(next)
    setLoaded(null)
    setOrder(NEWEST)
    setGifts(null)
  }

  const { rows, more } = loaded && loaded.section === section ? loaded : { rows: null, more: null }
  const isShelf = section === 'collection' || section === 'wantlist'
  const read = useMemo(
    () => (rows && isShelf ? rows.map((r) => ({ key: r.key, item: JSON.parse(r.value) as ProfileItem })) : []),
    [rows, isShelf],
  )
  const records = useMemo(() => arrangeShelf(read, order.text, order.sort, order.reversed), [read, order])
  // searching or sorting needs every record, not just the pages loaded so far
  const searching = order.text.trim() !== ''
  const wantAll = searching || order.sort !== 'added' || order.reversed
  const loadingRest = Boolean(isShelf && wantAll && more && !error)
  useEffect(() => {
    if (loadingRest && !loading) void load(more!)
  }, [loadingRest, loading, load, more])

  function retry() {
    setError(null)
    void loadHead()
  }

  return {
    head,
    missing,
    error,
    section,
    show,
    rows,
    more,
    load,
    loading,
    records,
    order,
    setOrder,
    gifts,
    setGifts,
    searching,
    loadingRest,
    loadHead,
    retry,
  }
}

export type Published = ReturnType<typeof usePublished>
