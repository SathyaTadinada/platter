import { Check } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, Redirect, useSearch } from 'wouter'
import { PlaySummary } from '../components/PlayButton'
import { DiscogsCredit } from '../components/ReleaseCardView'
import { RecordRow } from '../components/stats'
import { Button, buttonClass, listClass, Notice, Screen, Section, Spinner } from '../components/ui'
import type { LibraryItem } from '../db/db'
import { useSignedIn } from '../hooks/session'
import { useAsync } from '../hooks/useAsync'
import { formatBarcodeInput } from '../lib/barcode'
import { toCard } from '../lib/format'
import { recordHref } from '../lib/household'
import { findCopies } from './nowPlaying/findCopies'
import { Layout } from './nowPlaying/Layout'
import { NotYours } from './nowPlaying/NotYours'
import { ScanLink } from './nowPlaying/ScanLink'
import { usePlayOnce } from './nowPlaying/usePlayOnce'

// Scan in Play mode lands here: find the copy you own and log a play, or add it first
export function NowPlaying() {
  const barcode = new URLSearchParams(useSearch()).get('barcode')?.trim()
  // nothing to look up, so scan something first
  return barcode ? <Playing barcode={barcode} /> : <Redirect to="/scan?mode=play" replace />
}

function Playing({ barcode }: { barcode: string }) {
  const { client } = useSignedIn()
  const { item, picked, already, state, play } = usePlayOnce()
  const [addedTo, setAddedTo] = useState<string | null>(null)
  const found = useAsync(() => findCopies(client, barcode), [barcode, client])
  const { results = [], copies = [], pressings = [] } = found.data ?? {}

  // one copy: log it straight away, once per scan
  const only = copies.length === 1 ? copies[0] : undefined
  const logged = useRef<string | null>(null)
  useEffect(() => {
    if (!only || already || logged.current === barcode) return
    logged.current = barcode
    void play(only)
  }, [only, barcode]) // play only needs to run once per barcode

  const status: Record<typeof state, ReactNode> = {
    undone: 'Play undone',
    failed: 'Not logged',
    logging: 'Logging…',
    logged: (
      <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
        <Check size={16} aria-hidden />
        {addedTo ? `Added to ${addedTo} and logged` : 'Logged'}
      </span>
    ),
  }

  let body
  let cover: Pick<LibraryItem, 'cover' | 'thumb'> | undefined
  if (found.loading) body = <Spinner label="Looking for your copy" />
  else if (found.error) body = <Notice tone="error">{found.error.message}</Notice>
  else if (item) {
    cover = item
    body = (
      <Layout cover={item} title={item.title} artist={item.artist} status={status[state]}>
        <PlaySummary item={item} className="mt-2 text-sm text-stone-500" />
        <div className="mt-6 grid max-w-md grid-cols-2 gap-2">
          {state === 'undone' || state === 'failed' ? (
            <Button variant="secondary" onClick={() => play(item)}>
              {state === 'failed' ? 'Try again' : 'Log it again'}
            </Button>
          ) : (
            <Link href={recordHref(item)} className={buttonClass('secondary')}>
              Open record
            </Link>
          )}
          <ScanLink>Scan next</ScanLink>
        </div>
        <p className="mt-4">
          <DiscogsCredit url={`https://www.discogs.com/release/${item.releaseId}`} />
        </p>
      </Layout>
    )
  } else if (picked || only) {
    // a copy was found and is about to show
    body = <Spinner label="Looking for your copy" />
  } else if (copies.length) {
    cover = copies[0]
    body = (
      <Layout
        cover={copies[0]}
        title={copies[0].title}
        artist={copies[0].artist}
        status={copies[0].owner ? 'There’s more than one copy' : 'You have more than one copy'}
      >
        <div className="mt-6">
          <Section title="Which one’s on?">
            <ul className={listClass}>
              {copies.map((c) => (
                <li key={c.instanceId}>
                  <RecordRow item={c} detail={[c.owner, c.format, c.year || null].filter(Boolean).join(' · ')} onClick={() => play(c)} />
                </li>
              ))}
            </ul>
          </Section>
        </div>
      </Layout>
    )
  } else if (results.length) {
    cover = toCard(results[0])
    body = <NotYours barcode={barcode} results={results} pressings={pressings} onPlay={play} onAdded={setAddedTo} />
  } else {
    body = (
      <div className="max-w-md space-y-4">
        <Notice tone="info">Discogs doesn’t know the barcode {formatBarcodeInput(barcode)}.</Notice>
        <div className="grid grid-cols-2 gap-2">
          <Link href={`/results?barcode=${barcode}`} className={buttonClass('secondary')}>
            Look it up
          </Link>
          <ScanLink>Scan another</ScanLink>
        </div>
      </div>
    )
  }

  return (
    <Screen title="Now playing" back="/scan" width="wide" backdrop={cover?.cover ?? cover?.thumb}>
      {body}
    </Screen>
  )
}
