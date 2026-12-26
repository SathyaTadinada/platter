import { ChevronDown } from 'lucide-react'
import { inline } from './ui'

type Option = string | { value: string; label: string }

// Every dropdown. In a row of details it's plain text that lights up like the fields around it. boxed is
// for forms, the size of the text fields beside it, with an arrow. The list itself is the device's own.
export function Select({
  label,
  value,
  options,
  onChange,
  boxed = false,
  quiet = false,
  disabled,
  className = '',
}: {
  label: string
  value: string
  options: Option[]
  onChange: (value: string) => void
  boxed?: boolean
  quiet?: boolean // nothing picked yet, so it reads like a placeholder
  disabled?: boolean
  className?: string
}) {
  const select = (
    <select
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      // without appearance-none Safari draws its own box, at its own size
      className={`cursor-pointer appearance-none ${
        boxed
          ? 'min-h-12 w-full truncate rounded-xl border border-stone-300 bg-white pr-10 pl-3 text-base dark:border-stone-700 dark:bg-stone-900'
          : `${inline} [text-align-last:right]`
      } ${quiet ? 'font-normal text-stone-500' : ''} ${className}`}
    >
      {options.map((o) => {
        const { value, label } = typeof o === 'string' ? { value: o, label: o } : o
        return (
          <option key={value} value={value}>
            {label}
          </option>
        )
      })}
    </select>
  )
  if (!boxed) return select
  return (
    <span className="relative block">
      {select}
      <ChevronDown size={18} className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-stone-500" aria-hidden />
    </span>
  )
}
