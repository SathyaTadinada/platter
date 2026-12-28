import { FileUp } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button, ExternalLink, LoadError, Notice, Screen, Section, Spinner } from '../components/ui'
import { db } from '../db/db'
import { useSignedIn } from '../hooks/session'
import { useCollectionMeta } from '../hooks/useCollectionMeta'
import { parseDiscogsExport, planImport } from '../lib/csv'
import { planFills, waitingInBatch } from '../lib/queue'
import { discogsCollection } from '../lib/format'
import { Review, type Choice, type ImportFile } from './import/Review'

export function Import() {
  const { username } = useSignedIn()
  const meta = useCollectionMeta()
  const fileRef = useRef<HTMLInputElement>(null)
  const [loaded, setLoaded] = useState<ImportFile | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [choice, setChoice] = useState<Choice>({ owned: 'skip', replace: false })

  async function onFile(file: File) {
    setError(null)
    setLoaded(null)
    try {
      const parsed = parseDiscogsExport(await file.text())
      if (!parsed.rows.length) throw new Error('No records found in that file.')
      const plan = planImport(parsed, meta.data?.fields ?? [], meta.data?.folders ?? [])
      const copies = await db.collection.toArray()
      const owned = new Set(copies.map((c) => c.releaseId))
      const waiting = await waitingInBatch()
      const fillsFor = (replace: boolean) =>
        planFills(
          parsed.rows.filter((r) => owned.has(r.releaseId)),
          plan,
          copies,
          { replace },
        ).filter((f) => !waiting.copies.has(f.instanceId!))
      const fills = { keep: fillsFor(false), replace: fillsFor(true) }
      setLoaded({ name: file.name, parsed, plan, owned, waiting: waiting.releases, fills })
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <Screen title="Import collection" back="/settings">
      <Section>
        <p className="text-stone-600 dark:text-stone-400">
          Add records from your Discogs export or someone else’s. Ratings are copied, along with crates and fields that match yours by name.
        </p>
        <p className="text-sm text-stone-500">
          To get one, open your <ExternalLink href={discogsCollection(username)}>collection on Discogs</ExternalLink> and use Export.
        </p>
      </Section>

      <input
        ref={fileRef}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) onFile(f)
          e.target.value = ''
        }}
      />

      {meta.loading && !meta.data ? (
        <Spinner />
      ) : meta.error ? (
        <LoadError error={meta.error} onRetry={meta.reload} />
      ) : (
        <Button variant={loaded ? 'secondary' : 'primary'} className="w-full" onClick={() => fileRef.current?.click()}>
          <FileUp size={20} aria-hidden />
          {loaded ? 'Choose a different file' : 'Choose file'}
        </Button>
      )}

      {error && (
        <div className="mt-4">
          <Notice tone="error">{error}</Notice>
        </div>
      )}

      {loaded && <Review file={loaded} choice={choice} onChange={setChoice} />}
    </Screen>
  )
}
