import { useState } from 'react'
import { Link, useLocation } from 'wouter'
import { Button, Card } from '../../components/ui'
import { db, type QueueItem } from '../../db/db'
import type { ImportPlan, ParsedImport } from '../../lib/csv'
import { plural } from '../../lib/format'
import { enqueueCsv } from '../../lib/queue'

export type ImportFile = {
  name: string
  parsed: ParsedImport
  plan: ImportPlan
  owned: Set<number>
  waiting: Set<number> // releases already in the batch
  // details the file can add to copies already in the collection, keeping theirs where the two
  // differ or taking the file's
  fills: { keep: QueueItem[]; replace: QueueItem[] }
}

// What to do with records the collection already has, and whether the file's details replace yours
export type Choice = { owned: 'skip' | 'fill' | 'copy'; replace: boolean }

// What's in the file, and what of it goes to Batch
export function Review({ file, choice, onChange }: { file: ImportFile; choice: Choice; onChange: (c: Choice) => void }) {
  const [, navigate] = useLocation()
  const [busy, setBusy] = useState(false)

  // records already waiting in the batch aren't queued again
  const rows = file.parsed.rows.filter((r) => !file.waiting.has(r.releaseId))
  const waitingCount = file.parsed.rows.length - rows.length
  const missing = rows.filter((r) => !file.owned.has(r.releaseId))
  const ownedCount = rows.length - missing.length
  const fills = choice.replace ? file.fills.replace : file.fills.keep
  // copies where the file says something different from what's there
  const differ = file.fills.replace.filter((f) => f.was).length

  const toAdd = choice.owned === 'copy' ? rows : missing
  const toFill = choice.owned === 'fill' ? fills : []
  const total = toAdd.length + toFill.length

  const matchedFields = Object.keys(file.plan.fieldMap)
  const matchedFolders = Object.values(file.plan.folderMap)
  const rated = file.parsed.rows.filter((r) => r.rating).length

  async function queue() {
    setBusy(true)
    await enqueueCsv(toAdd, file.plan)
    if (toFill.length) await db.queue.bulkAdd(toFill.map((f, i) => ({ ...f, createdAt: Date.now() + toAdd.length + i })))
    navigate('/batch')
  }

  return (
    <div className="mt-6 space-y-4">
      <Card className="space-y-3">
        <p className="font-semibold">{file.name}</p>
        <ul className="space-y-1.5 text-sm">
          <li>{plural(file.parsed.rows.length, 'record')} in the file</li>
          {waitingCount > 0 && <li className="text-stone-500">{plural(waitingCount, 'record')} already in the batch</li>}
          {file.parsed.skipped.length > 0 && (
            <li className="text-stone-500">
              {plural(file.parsed.skipped.length, 'row')} skipped ({[...new Set(file.parsed.skipped.map((s) => s.reason))].join(', ')})
            </li>
          )}
          <li>
            {matchedFields.length ? <>Copies {matchedFields.join(', ')}</> : <span className="text-stone-500">No matching fields</span>}
          </li>
          {file.plan.missingFields.length > 0 && (
            <li className="text-stone-500">
              Skips fields you don’t have: {file.plan.missingFields.join(', ')}.{' '}
              <Link href="/setup" className="underline">
                Set up fields
              </Link>
            </li>
          )}
          {rated > 0 && <li>Copies {plural(rated, 'rating')}</li>}
          {matchedFolders.length > 0 && <li>Uses your crates: {matchedFolders.map((f) => f.name).join(', ')}</li>}
          {file.plan.missingFolders.length > 0 && (
            <li className="text-stone-500">
              Crates you don’t have: {file.plan.missingFolders.join(', ')}. Those records go to the crate you pick in the batch.
            </li>
          )}
        </ul>
      </Card>

      {ownedCount > 0 && (
        <fieldset className="rounded-2xl bg-white p-4 ring-1 ring-stone-200 dark:bg-stone-900 dark:ring-stone-800">
          <legend className="sr-only">Records you already have</legend>
          <p className="mb-2 text-sm font-medium">You already have {plural(ownedCount, 'record')}</p>
          {(
            [
              ['skip', 'Skip them'],
              ['fill', 'Add details from the file'],
              ['copy', 'Add another copy of each'],
            ] as const
          ).map(([value, label]) => {
            const nothing = value === 'fill' && !file.fills.replace.length
            return (
              <div key={value}>
                <label className={`flex min-h-10 items-center gap-3 text-sm ${nothing ? 'text-stone-500' : 'cursor-pointer'}`}>
                  <input
                    type="radio"
                    name="owned"
                    value={value}
                    checked={choice.owned === value}
                    disabled={nothing}
                    onChange={() => onChange({ ...choice, owned: value })}
                    className="size-4"
                  />
                  <span className="flex-1">{label}</span>
                  {value === 'fill' && (
                    <span className="text-stone-500 tabular-nums">
                      {nothing ? 'Nothing to add' : fills.length ? plural(fills.length, 'record') : 'Nothing missing'}
                    </span>
                  )}
                </label>
                {value === 'fill' && choice.owned === 'fill' && differ > 0 && (
                  <div
                    role="radiogroup"
                    aria-label="Where they differ"
                    className="mb-1 ml-7 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm"
                  >
                    <span className="text-stone-500">Where they differ</span>
                    {(
                      [
                        [false, 'Keep mine'],
                        [true, 'Use the file’s'],
                      ] as const
                    ).map(([on, text]) => (
                      <label key={text} className="flex min-h-9 cursor-pointer items-center gap-2">
                        <input
                          type="radio"
                          name="differ"
                          checked={choice.replace === on}
                          onChange={() => onChange({ ...choice, replace: on })}
                          className="size-4"
                        />
                        {text}
                      </label>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </fieldset>
      )}

      <Button className="w-full" onClick={queue} disabled={busy || !total}>
        {!total
          ? 'Nothing new to add'
          : toFill.length
            ? `Send ${plural(total, 'record')} to the batch`
            : `Add ${plural(total, 'record')} to the batch`}
      </Button>
      <p className="text-center text-xs text-stone-500">You’ll review them in the batch before anything changes on Discogs.</p>
    </div>
  )
}
