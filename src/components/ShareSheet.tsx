import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { useListening } from '../hooks/plays'
import { useCurrency } from '../hooks/prices'
import { useSignedIn } from '../hooks/session'
import { useAsync } from '../hooks/useAsync'
import { libraryItems } from '../lib/masters'
import { recordCollectionValue } from '../lib/pricing'
import { CARD, cardAlt, cardFacts, collectionCard, drawCard, type CardTheme, type ShareCard } from '../lib/shareCard'
import { formatMoney } from '../lib/value'
import { ShareImage, useImage } from './ShareImage'
import { Sheet } from './Sheet'
import { Segmented, Spinner } from './ui'

// The accent shade that reads well on a light or dark card
function cardAccent(theme: CardTheme) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(theme === 'dark' ? '--color-accent-400' : '--color-accent-700')
  return v.trim() || '#b45309'
}

const appIsDark = () => {
  const root = document.documentElement.classList
  return root.contains('dark') || (!root.contains('light') && matchMedia('(prefers-color-scheme: dark)').matches)
}

// A picture of the collection's numbers to save or send
export function CollectionShare({ onClose }: { onClose: () => void }) {
  const { client, username } = useSignedIn()
  const currency = useCurrency()
  const items = useLiveQuery(libraryItems, [])
  const listening = useListening()
  const value = useAsync(
    () => (currency ? recordCollectionValue(client, username, currency) : Promise.resolve(undefined)),
    [client, username, currency],
  )
  const ready = items && listening && currency && !value.loading
  const card = useMemo(() => {
    if (!ready) return undefined
    const total = value.data && formatMoney(value.data.snap.median, currency, { whole: true })
    return collectionCard(cardFacts(username, items, listening.rows, total))
  }, [ready, items, listening, value.data, currency, username])
  return <ShareSheet card={card} name={`${username}-records`} onClose={onClose} />
}

// Draws a card (undefined while its numbers load), in light or dark, to share or save
export function ShareSheet({ card, name, onClose }: { card?: ShareCard; name: string; onClose: () => void }) {
  const [theme, setTheme] = useState<CardTheme>(appIsDark() ? 'dark' : 'light')
  const draw = useMemo(
    () => card && ((canvas: HTMLCanvasElement) => drawCard(canvas, card, cardAccent(theme), location.host, theme)),
    [card, theme],
  )
  const image = useImage(draw, name)

  return (
    <Sheet
      title="Share"
      onClose={onClose}
      width="md"
      bodyClassName="p-5"
      footer={
        <div className="flex flex-wrap gap-2">
          <ShareImage image={image} />
        </div>
      }
    >
      <div className="flex justify-center">
        <Segmented
          label="Card theme"
          size="sm"
          className="mb-4"
          options={[
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
          value={theme}
          onChange={setTheme}
        />
      </div>
      <div
        className="mx-auto w-full max-w-72 overflow-hidden rounded-2xl ring-1 ring-stone-200 dark:ring-stone-700"
        style={{ aspectRatio: `${CARD.width} / ${CARD.height}` }}
      >
        {image ? (
          <img src={image.url} alt={card ? cardAlt(card) : ''} className="size-full" />
        ) : (
          <div className="grid size-full place-items-center">
            <Spinner />
          </div>
        )}
      </div>
    </Sheet>
  )
}
