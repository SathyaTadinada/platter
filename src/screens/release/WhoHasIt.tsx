import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

// Under a record that's being looked at. Plain text, like "No plays yet" beside Log a play, so it
// doesn't read as a small button next to a real one.
export const WhoHasIt = ({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) => (
  <p className="inline-flex items-center gap-1.5 text-sm text-stone-500">
    <Icon size={16} className="shrink-0" aria-hidden />
    {children}
  </p>
)
