import { Check } from 'lucide-react'
import { useState } from 'react'
import { gradesOf } from '../lib/grades'
import { Select } from './Select'
import { Sheet } from './Sheet'
import { inline, listClass } from './ui'

// A custom field's dropdown. A condition opens a list with what each grade means; any other is a plain one.
// first: what goes before the field's own options, such as "Not set"
export function OptionSelect({
  label,
  value,
  first,
  options,
  onChange,
  quiet,
}: {
  label: string
  value: string
  first: { value: string; label: string }[]
  options: string[]
  onChange: (value: string) => void
  quiet?: boolean // nothing picked yet, so it reads like a placeholder
}) {
  const [open, setOpen] = useState(false)
  const grades = gradesOf(label, options)
  if (!grades) return <Select label={label} value={value} onChange={onChange} quiet={quiet} options={[...first, ...options]} />

  const rows = [...first.map((f) => ({ value: f.value, name: f.label, short: undefined, meaning: undefined })), ...grades]
  const shown = first.find((f) => f.value === value)?.label ?? value
  return (
    <>
      <button
        type="button"
        aria-label={`${label}, ${shown}`}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className={`${inline} truncate ${quiet ? 'font-normal text-stone-500' : ''}`}
      >
        {shown}
      </button>
      {open && (
        <Sheet title={label} width="md" background="page" bodyClassName="p-4" onClose={() => setOpen(false)}>
          <div role="radiogroup" aria-label={label} className={listClass}>
            {rows.map((r) => (
              <button
                key={r.value}
                type="button"
                role="radio"
                aria-checked={r.value === value}
                onClick={() => {
                  setOpen(false)
                  if (r.value !== value) onChange(r.value)
                }}
                className="flex min-h-13 w-full items-center gap-3 px-4 py-2 text-left hover:bg-stone-50 active:bg-stone-100 dark:hover:bg-stone-800/50 dark:active:bg-stone-800"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">
                    {r.name}
                    {r.short && <span className="ml-1.5 font-normal text-stone-500">{r.short}</span>}
                  </span>
                  {r.meaning && <span className="block text-sm text-stone-500">{r.meaning}</span>}
                </span>
                {r.value === value && <Check size={18} className="shrink-0 text-accent" aria-hidden />}
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </>
  )
}
