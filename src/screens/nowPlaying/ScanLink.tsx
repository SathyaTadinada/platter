import { ScanBarcode } from 'lucide-react'
import { Link } from 'wouter'
import { buttonClass } from '../../components/ui'

export function ScanLink({ variant, children }: { variant?: 'secondary'; children: string }) {
  return (
    <Link href="/scan?mode=play" className={buttonClass(variant)}>
      <ScanBarcode size={18} aria-hidden />
      {children}
    </Link>
  )
}
