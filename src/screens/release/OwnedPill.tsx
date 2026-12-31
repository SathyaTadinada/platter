import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { tagShape } from '../../components/ui'

// Under a record that's being looked at: who has it
export const OwnedPill = ({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) => (
  <p className={`inline-flex items-center gap-1.5 bg-accent-100 text-accent-700 dark:bg-accent/20 dark:text-accent ${tagShape}`}>
    <Icon size={14} aria-hidden />
    {children}
  </p>
)
