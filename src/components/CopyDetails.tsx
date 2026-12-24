import { Check, Minus, Plus } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { CollectionField, Folder } from '../api/discogs/types'
import type { LibraryItem } from '../db/db'
import { useFieldSuggestions } from '../hooks/useFields'
import type { FieldKey, FieldMatch } from '../lib/fields'
import { formatPrice } from '../lib/metadata'
import { PriceInput } from './PriceInput'
import { CrateSelect } from './CrateSelect'
import { DateInput } from './DateInput'
import { List } from './ui'
import { LoanField } from './LoanField'

type Kind = 'select' | 'price' | 'date' | 'count' | 'notes' | 'loan' | 'text'

export function kindOf(field: CollectionField, key: FieldKey | undefined): Kind {
  if (field.type === 'dropdown') return 'select'
  if (key === 'purchasePrice') return 'price'
  if (key === 'purchaseDate' || key === 'lastPlayed') return 'date'
  if (key === 'playCount') return 'count'
  if (key === 'lentTo') return 'loan'
  if (key === 'notes' || (field.lines ?? 1) > 1) return 'notes'
  return 'text'
}

// Inputs that look like plain values until hovered or focused
export const inline =
  'min-h-10 w-full min-w-0 rounded-lg bg-transparent px-2 text-right font-medium placeholder:font-normal placeholder:text-stone-500 hover:bg-stone-100 focus:bg-stone-100 focus:outline-none focus:ring-2 focus:ring-accent/60 dark:hover:bg-stone-800 dark:focus:bg-stone-800'

export function Row({ label, saved, children, stacked }: { label: string; saved?: boolean; children: ReactNode; stacked?: boolean }) {
  return (
    <li className={stacked ? 'px-4 py-3' : 'flex min-h-14 items-center gap-3 px-4 py-1.5'}>
      <span className={`flex shrink-0 items-center gap-1.5 text-sm text-stone-500 ${stacked ? 'mb-1' : 'max-w-[45%]'}`}>
        {label}
        {saved && <Check size={14} className="text-emerald-600 dark:text-emerald-400" aria-label="Saved" />}
      </span>
      {/* every control gets the same width so the column lines up */}
      <div className={stacked ? '' : 'ml-auto w-full max-w-[15rem] min-w-0'}>{children}</div>
    </li>
  )
}

const SUGGESTED: FieldKey[] = ['purchasedFrom', 'location', 'lentTo']

type Props = {
  item: LibraryItem
  folders: Folder[]
  fields: CollectionField[]
  matches: FieldMatch[] | null
  currency: string
  onMove: (folderId: number) => void
  onSetField: (field: CollectionField, value: string) => Promise<boolean> // whether it saved
}

// The copy's own details, edited in place: crate, date added and every custom field
export function CopyDetails({ item, folders, fields, matches, currency, onMove, onSetField }: Props) {
  const added = new Date(item.dateAdded)
  const keyOf = (f: CollectionField) => matches?.find((m) => m.field?.id === f.id)?.spec.key
  const [stores, locations, borrowers] = useFieldSuggestions(matches, SUGGESTED)

  return (
    <List>
      <Row label="Crate">
        <CrateSelect
          value={item.folderId}
          folders={folders}
          onChange={onMove}
          className={`${inline} cursor-pointer appearance-none [text-align-last:right]`}
        />
      </Row>
      <Row label="Added">
        <span className="block px-2 text-right font-medium">
          {Number.isNaN(added.getTime()) ? '' : added.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
        </span>
      </Row>
      {/* in Discogs' order, except notes, which go last since they can run long */}
      {[...fields]
        .sort((a, b) => Number(kindOf(a, keyOf(a)) === 'notes') - Number(kindOf(b, keyOf(b)) === 'notes'))
        .map((f) => {
          const key = keyOf(f)
          return (
            <Field
              key={f.id}
              field={f}
              kind={kindOf(f, key)}
              value={item.fields[f.id] ?? ''}
              currency={currency}
              suggestions={key === 'purchasedFrom' ? stores : key === 'location' ? locations : key === 'lentTo' ? borrowers : []}
              onSave={(v) => onSetField(f, v)}
            />
          )
        })}
    </List>
  )
}

export function Field({
  field,
  kind,
  value,
  currency,
  suggestions,
  onSave,
  quiet,
}: {
  field: CollectionField
  kind: Kind
  value: string
  currency: string
  suggestions: string[]
  onSave: (v: string) => Promise<boolean> | void // whether it saved, for the tick
  quiet?: boolean // for forms that save later
}) {
  const id = useId()
  const [draft, setDraft] = useState(value)
  const [saved, setSaved] = useState(false)
  const notesRef = useRef<HTMLTextAreaElement>(null)
  const cancelled = useRef(false)
  // notes that didn't save, which stay in the field rather than going with the edit
  const unsaved = useRef<string | null>(null)
  useEffect(() => setDraft(unsaved.current ?? value), [value])
  useEffect(() => {
    if (!saved) return
    const t = setTimeout(() => setSaved(false), 1500)
    return () => clearTimeout(t)
  }, [saved])

  // notes grow with their content
  useEffect(() => {
    const el = notesRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [draft])

  async function commit(v: string) {
    unsaved.current = null
    if (v === value) return
    setDraft(v)
    if (kind === 'notes') unsaved.current = v
    if (!(await onSave(v))) return
    if (unsaved.current === v) unsaved.current = null
    setSaved(true)
  }

  // Escape leaves the field too, and what was typed isn't gone from the draft until the next render
  const commitOnBlur = (v: string) => {
    if (!cancelled.current) commit(v)
    cancelled.current = false
  }

  const blurOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') e.currentTarget.blur()
    if (e.key === 'Escape') {
      setDraft(value)
      cancelled.current = true
      e.currentTarget.blur()
    }
  }

  switch (kind) {
    case 'select':
      return (
        <Row label={field.name} saved={saved}>
          <select
            aria-label={field.name}
            value={value}
            onChange={(e) => commit(e.target.value)}
            className={`${inline} cursor-pointer appearance-none [text-align-last:right]`}
          >
            <option value="">Not set</option>
            {field.type === 'dropdown' &&
              field.options.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
          </select>
        </Row>
      )

    case 'count': {
      const n = Number.parseInt(value, 10) || 0
      return (
        <Row label={field.name} saved={saved}>
          <span className="flex items-center justify-end gap-1">
            <button
              type="button"
              aria-label="One fewer"
              disabled={n === 0}
              onClick={() => commit(String(n - 1))}
              className="relative rounded-full p-1.5 after:absolute after:-inset-2 hover:bg-stone-100 disabled:opacity-30 dark:hover:bg-stone-800"
            >
              <Minus size={16} />
            </button>
            <span className="min-w-8 text-center font-medium tabular-nums">{n}</span>
            <button
              type="button"
              aria-label="One more"
              onClick={() => commit(String(n + 1))}
              className="relative rounded-full p-1.5 after:absolute after:-inset-2 hover:bg-stone-100 dark:hover:bg-stone-800"
            >
              <Plus size={16} />
            </button>
          </span>
        </Row>
      )
    }

    case 'loan':
      return (
        <LoanField
          label={field.name}
          value={value}
          suggestions={suggestions}
          saved={saved}
          onSave={async (v) => {
            const ok = Boolean(await onSave(v))
            if (ok) setSaved(true)
            return ok
          }}
        />
      )

    case 'date':
      return (
        <Row label={field.name} saved={saved}>
          <DateInput
            value={draft}
            // a year typed a digit at a time passes through 0002, 0020, and 0202 on the way to 2026
            onChange={(v) => (v.startsWith('0') ? setDraft(v) : commit(v))}
            label={field.name}
          />
        </Row>
      )

    case 'notes':
      return (
        <Row label={field.name} saved={saved} stacked>
          <textarea
            ref={notesRef}
            aria-label={field.name}
            value={draft}
            // forms filling in a new copy keep it to a line until something's typed; it grows from there
            rows={quiet ? 1 : 3}
            placeholder="Add notes"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => commit(draft.trim())}
            className={`${inline} resize-none py-2 !text-left`}
          />
        </Row>
      )

    case 'price':
      return (
        <Row label={field.name} saved={saved}>
          <PriceInput
            aria-label={field.name}
            value={draft}
            onChange={setDraft}
            onBlur={() => commitOnBlur(formatPrice(draft, currency) ?? '')}
            onKeyDown={blurOnEnter}
          />
        </Row>
      )

    default:
      return (
        <Row label={field.name} saved={saved}>
          <input
            aria-label={field.name}
            value={draft}
            placeholder="Add"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => commitOnBlur(draft.trim())}
            onKeyDown={blurOnEnter}
            list={suggestions.length ? `${id}-s` : undefined}
            autoComplete="off"
            className={inline}
          />
          {suggestions.length > 0 && (
            <datalist id={`${id}-s`}>
              {suggestions.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          )}
        </Row>
      )
  }
}
