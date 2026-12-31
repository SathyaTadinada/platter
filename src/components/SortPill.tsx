import { ArrowDownUp, ArrowDownWideNarrow, ArrowUpNarrowWide } from 'lucide-react'
import { descending, type SortKey } from '../lib/library'
import { Menu } from './Menu'

type Sort = { key: SortKey; label: string; order: [string, string] }

// each side of the pill
const half = 'after:absolute after:inset-x-0 after:-inset-y-1 hover:bg-stone-900/5 dark:hover:bg-white/5'

// What to sort by, and a separate button that turns it around in one tap
export function SortPill({
  sorts,
  sort,
  reversed,
  onChange,
}: {
  sorts: Sort[]
  sort: SortKey
  reversed: boolean
  onChange: (sort: SortKey, reversed: boolean) => void
}) {
  const sorting = sorts.find((s) => s.key === sort) ?? sorts[0]
  return (
    <div className="flex min-w-0 items-center rounded-full bg-stone-900/10 dark:bg-white/10">
      <Menu
        label="Sort by"
        current={sorting.label}
        align="left"
        className="min-w-0"
        buttonClassName={`relative inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-l-full py-1 pr-2.5 pl-3 text-sm font-medium ${half}`}
        button={
          <>
            <ArrowDownUp size={16} className="shrink-0" aria-hidden />
            <span className="truncate whitespace-nowrap">{sorting.label}</span>
          </>
        }
        // picking the current sort again turns it around too
        items={sorts.map((s) => ({
          label: s.label,
          checked: s.key === sort,
          note: s.key === sort ? s.order[reversed ? 1 : 0] : undefined,
          checkedMark: <SortArrow sort={s.key} reversed={reversed} />,
          onSelect: () => onChange(s.key, s.key === sort ? !reversed : false),
        }))}
      />
      <button
        type="button"
        onClick={() => onChange(sort, !reversed)}
        aria-label={`${sorting.order[reversed ? 1 : 0]}. Reverse order`}
        title={sorting.order[reversed ? 1 : 0]}
        className={`relative inline-flex min-h-9 items-center rounded-r-full border-l border-stone-300 px-3.5 dark:border-stone-700 ${half}`}
      >
        <SortArrow sort={sort} reversed={reversed} />
      </button>
    </div>
  )
}

// Which way a sort runs: high to low, or low to high (A to Z)
function SortArrow({ sort, reversed }: { sort: SortKey; reversed: boolean }) {
  const Icon = descending(sort, reversed) ? ArrowDownWideNarrow : ArrowUpNarrowWide
  return <Icon size={16} className="shrink-0" aria-hidden />
}
