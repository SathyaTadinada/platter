import { useState } from 'react'
import { formatLoan, lentFor, loanName, parseLoan } from '../lib/loans'
import { Row } from './CopyDetails'
import { SuggestInput } from './SuggestInput'
import { toast } from './Toaster'

// The Lent To field on a record page: who has it and for how long, or the name typed in like
// any other field (saved with today's date, so the page can say how long it's been out)
export function LoanField({
  label,
  value,
  suggestions,
  saved,
  onSave,
}: {
  label: string
  value: string
  suggestions: string[]
  saved: boolean
  onSave: (v: string) => Promise<boolean> // whether it saved
}) {
  const [draft, setDraft] = useState('')
  const loan = parseLoan(value)
  const names = [...new Set(suggestions.map(loanName))]

  async function returned() {
    if (!(await onSave(''))) return
    toast(`Marked as back from ${loan!.to}`, { action: { label: 'Undo', onClick: () => onSave(value) } })
  }

  async function lend() {
    const to = draft.trim()
    if (!to) return
    if (await onSave(formatLoan(to))) setDraft('')
  }

  return (
    <Row label={label} saved={saved}>
      {loan ? (
        <span className="flex items-center justify-end gap-2">
          <span className="min-w-0 text-right">
            <span className="block truncate font-medium">{loan.to}</span>
            {loan.since && <span className="block text-xs text-stone-500">{lentFor(loan.since)}</span>}
          </span>
          <button
            type="button"
            onClick={returned}
            className="shrink-0 rounded-full bg-stone-200 px-3 py-1 text-sm font-medium hover:bg-stone-300 dark:bg-stone-800 dark:hover:bg-stone-700"
          >
            Got it back
          </button>
        </span>
      ) : (
        <SuggestInput
          label={label}
          value={draft}
          suggestions={names}
          onChange={setDraft}
          onBlur={lend}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          autoCapitalize="words"
        />
      )}
    </Row>
  )
}
