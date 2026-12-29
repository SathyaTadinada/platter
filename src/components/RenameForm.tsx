import { useState } from 'react'
import { Button, smallFieldClass } from './ui'

// Renames something in its own row of a list. what: what the field holds, never "name", since Safari offers contacts
// to any field that mentions one.
export function RenameForm({
  what,
  name: before,
  maxLength,
  onSave,
  onCancel,
}: {
  what: string
  name: string
  maxLength?: number
  onSave: (name: string) => void
  onCancel: () => void
}) {
  const [name, setName] = useState(before)
  return (
    <form
      className="flex w-full flex-wrap items-center gap-2 sm:flex-nowrap"
      onSubmit={(e) => {
        e.preventDefault()
        if (name.trim()) onSave(name.trim())
      }}
    >
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        aria-label={what}
        autoComplete="off"
        maxLength={maxLength}
        autoFocus
        className={`${smallFieldClass} sm:w-auto sm:flex-1`}
      />
      <Button type="submit" size="sm" className="flex-1 sm:flex-none">
        Save
      </Button>
      <Button variant="ghost" size="sm" className="flex-1 sm:flex-none" onClick={onCancel}>
        Cancel
      </Button>
    </form>
  )
}
