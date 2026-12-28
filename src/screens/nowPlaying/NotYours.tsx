import { useState } from 'react'
import { Link } from 'wouter'
import { addToFolder, getRelease } from '../../api/discogs/endpoints'
import type { SearchResult } from '../../api/discogs/types'
import { Row } from '../../components/CopyDetails'
import { CrateSelect } from '../../components/CrateSelect'
import { RecordRow } from '../../components/stats'
import { Button, List, listClass, Notice, Section } from '../../components/ui'
import { db, setSetting, type LibraryItem } from '../../db/db'
import { useCrateChoice } from '../../hooks/crate'
import { useSignedIn } from '../../hooks/session'
import { invalidateCollectionMeta, useCollectionMeta } from '../../hooks/useCollectionMeta'
import { rememberRelease } from '../../lib/barcodes'
import { toCard, type ReleaseCard } from '../../lib/format'
import { itemFromRelease } from '../../lib/items'
import { rememberLength } from '../../lib/stylus'
import { Layout } from './Layout'
import { ScanLink } from './ScanLink'

const where = (c: ReleaseCard) => [c.country, c.year].filter(Boolean).join(' · ')

// A record that isn't in the collection: play another pressing you have, or add this one and play it
export function NotYours({
  barcode,
  results,
  pressings,
  onPlay,
  onAdded,
}: {
  barcode: string
  results: SearchResult[]
  pressings: LibraryItem[]
  onPlay: (i: LibraryItem) => Promise<void>
  onAdded: (crate: string) => void
}) {
  const { client, username } = useSignedIn()
  const folders = useCollectionMeta().data?.folders ?? []
  const [folderId, setFolderId] = useCrateChoice(folders)
  const [adding, setAdding] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function add(r: SearchResult) {
    if (!folderId) return
    setAdding(r.id)
    setError(null)
    try {
      const release = await getRelease(client, r.id, { photos: true })
      const { instance_id } = await addToFolder(client, username, folderId, r.id)
      const added = itemFromRelease(release, instance_id, folderId)
      await db.collection.put(added)
      await setSetting('lastFolderId', folderId)
      rememberRelease(release)
      rememberLength(release)
      invalidateCollectionMeta()
      onAdded(folders.find((f) => f.id === folderId)?.name ?? 'your collection')
      await onPlay(added)
    } catch (e) {
      setError(`Couldn’t add it: ${(e as Error).message}`)
    } finally {
      setAdding(null)
    }
  }

  const cards = results.map(toCard)
  const [card] = cards
  const several = cards.length > 1

  return (
    <Layout
      cover={card}
      title={card.title}
      artist={card.artist}
      status={pressings.length ? 'You have a different pressing' : 'Not in your collection'}
    >
      <p className="mt-1 text-sm text-stone-500">
        {several ? `${cards.length} pressings share this barcode` : [card.label, card.catno, where(card)].filter(Boolean).join(' · ')}
      </p>
      <div className="mt-6 space-y-6">
        {pressings.length > 0 && (
          <Section title="In your collection">
            <ul className={listClass}>
              {pressings.map((p) => (
                <li key={p.instanceId}>
                  <RecordRow item={p} detail={[p.format, p.year || null].filter(Boolean).join(' · ')} onClick={() => onPlay(p)}>
                    <span className="text-sm font-semibold">Log play</span>
                  </RecordRow>
                </li>
              ))}
            </ul>
          </Section>
        )}
        <Section title="Add to your collection">
          <div className="space-y-3">
            <List>
              <Row label="Crate">
                <CrateSelect value={folderId} folders={folders} onChange={setFolderId} disabled={!folders.length || adding !== null} />
              </Row>
            </List>
            {several ? (
              <>
                <p className="px-1 text-sm text-stone-500">Which pressing is it? Tap yours to add it and log the play.</p>
                <ul className={listClass}>
                  {cards.map((c, i) => (
                    <li key={c.id}>
                      <RecordRow
                        item={{ instanceId: c.id, title: where(c) || c.title, artist: '', thumb: c.thumb }}
                        detail={[c.format, c.catno].filter(Boolean).join(' · ')}
                        onClick={() => add(results[i])}
                      >
                        {adding === c.id ? (
                          <span className="block size-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                        ) : (
                          <span className="text-sm font-semibold">Add</span>
                        )}
                      </RecordRow>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <Button className="w-full max-w-md" disabled={!folderId || adding !== null} onClick={() => add(results[0])}>
                {adding !== null ? 'Adding…' : 'Add and log the play'}
              </Button>
            )}
            {error && <Notice tone="error">{error}</Notice>}
          </div>
        </Section>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <ScanLink variant="secondary">Scan another</ScanLink>
          <Link href={`/results?barcode=${barcode}`} className="text-sm text-stone-500 underline underline-offset-2">
            {several ? 'Compare the pressings' : 'Open the release'}
          </Link>
        </div>
      </div>
    </Layout>
  )
}
