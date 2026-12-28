import { House } from 'lucide-react'
import { Menu } from '../../components/Menu'
import type { Housemate } from '../../lib/cloudApi'

// Whose records show: everyone's in the household, yours, or one other person's. It stands out like
// Filters does once it's narrowed down.
export function WhosePill({
  me,
  others,
  whose,
  counts,
  onChange,
}: {
  me: string
  others: Housemate[]
  whose?: string
  counts?: number[] // how many records each choice shows, in the menu's order
  onChange: (whose?: string) => void
}) {
  const choices = [
    { whose: undefined, label: 'Everyone' },
    { whose: me, label: 'Mine' },
    ...others.map((m) => ({ whose: m.username, label: m.username })),
  ]
  const label = choices.find((c) => c.whose === whose)?.label ?? 'Everyone'
  return (
    <Menu
      label="Whose records"
      current={label}
      align="left"
      className="min-w-0"
      buttonClassName={`inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-full px-3 text-sm font-medium ${
        whose ? 'bg-stone-900 text-white dark:bg-accent dark:text-accent-fg' : 'bg-stone-200 dark:bg-stone-800'
      }`}
      button={
        <>
          <House size={16} className="shrink-0" aria-hidden />
          {/* no room for a name on a phone, where the filled pill says it's narrowed */}
          <span className="hidden max-w-32 truncate sm:inline">{label}</span>
        </>
      }
      items={choices.map((c, i) => ({ label: c.label, count: counts?.[i], checked: c.whose === whose, onSelect: () => onChange(c.whose) }))}
    />
  )
}
