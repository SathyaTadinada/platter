import { Disc3 } from 'lucide-react'
import { Link } from 'wouter'
import { buttonClass, Empty } from './ui'

// Your own collection before there's anything in it
export function NoRecords() {
  return (
    <Empty
      icon={Disc3}
      title="No records yet"
      text="Scan a record or import a collection to get started."
      actions={
        <>
          <Link href="/scan" className={buttonClass('primary')}>
            Scan a record
          </Link>
          <Link href="/import" className={buttonClass('secondary')}>
            Import collection
          </Link>
        </>
      }
    />
  )
}
