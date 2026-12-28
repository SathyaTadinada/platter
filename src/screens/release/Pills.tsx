import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

const pill = 'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium'
const quiet = 'bg-stone-900/5 hover:bg-stone-900/10 dark:bg-white/10 dark:hover:bg-white/15'
const strong = 'bg-stone-900 text-white hover:opacity-90 active:opacity-80 dark:bg-accent dark:text-accent-fg'

type Props = { icon: LucideIcon; children: ReactNode }

// Under a record that's being looked at: who has it, and what can be done with it
export const OwnedPill = ({ icon: Icon, children }: Props) => (
  <p className={`${pill} bg-accent-100 text-accent-700 dark:bg-accent/20 dark:text-accent`}>
    <Icon size={16} aria-hidden />
    {children}
  </p>
)

export const ActionPill = ({ icon: Icon, children, onClick, stands }: Props & { onClick: () => void; stands?: boolean }) => (
  <button type="button" onClick={onClick} className={`${pill} ${stands ? strong : quiet}`}>
    <Icon size={16} aria-hidden />
    {children}
  </button>
)
