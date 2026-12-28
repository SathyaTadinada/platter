import type { ReactNode } from 'react'
import { Cover } from '../../components/Cover'
import type { LibraryItem } from '../../db/db'

// Laid out like a record page: the cover, and beside it on wide screens (under it on phones)
// what was found and what to do next
export function Layout({
  cover,
  status,
  title,
  artist,
  children,
}: {
  cover: Pick<LibraryItem, 'cover' | 'thumb'>
  status: ReactNode
  title: string
  artist: string
  children: ReactNode
}) {
  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,17rem)_1fr] lg:gap-8 xl:grid-cols-[minmax(0,22rem)_1fr] xl:gap-10">
      <Cover item={cover} className="mx-auto aspect-square w-full max-w-sm rounded-2xl shadow-xl ring-1 ring-black/10" />
      <div className="mt-6 min-w-0 lg:mt-0">
        <p className="text-sm font-medium text-stone-500">{status}</p>
        <h2 className="mt-1 text-2xl font-bold tracking-tight lg:text-3xl">{title}</h2>
        <p className="text-lg text-stone-600 dark:text-stone-300">{artist}</p>
        {children}
      </div>
    </div>
  )
}
