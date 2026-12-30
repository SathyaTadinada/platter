import { LogOut, Monitor, Pencil, Smartphone, Tablet } from 'lucide-react'
import { RenameForm } from '../../components/RenameForm'
import { IconButton } from '../../components/ui'
import type { DeviceInfo } from '../../lib/cloudApi'
import { timeAgo } from '../../lib/time'

const ICONS = { phone: Smartphone, tablet: Tablet, computer: Monitor }

// One device: its name, when it was last used, and buttons to rename it or sign it out. Renaming
// happens in the row, as it does for crates.
export function Device({
  device,
  editing,
  onEdit,
  onDone,
  onRename,
  onSignOut,
}: {
  device: DeviceInfo
  editing: boolean
  onEdit: () => void
  onDone: () => void
  onRename: (name: string) => void
  onSignOut: () => void
}) {
  const shown = device.name ?? 'Unknown device'
  const Icon = ICONS[device.kind ?? 'computer']

  if (editing) {
    return (
      <li className="px-4 py-2">
        <RenameForm what="Device" name={device.name ?? ''} maxLength={60} onSave={onRename} onCancel={onDone} />
      </li>
    )
  }
  return (
    <li className="flex min-h-13 items-center gap-3 py-2 pr-2 pl-4">
      <Icon size={20} className="shrink-0 text-stone-500" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2">{shown}</p>
        <p className="line-clamp-2 text-sm text-stone-500">
          {device.current ? 'This device' : `Last used ${timeAgo(device.lastSeenAt ?? device.createdAt)}`}
        </p>
      </div>
      <IconButton label={`Rename ${shown}`} onClick={onEdit}>
        <Pencil size={18} />
      </IconButton>
      {!device.current && (
        <IconButton label={`Sign out ${shown}`} danger onClick={onSignOut}>
          <LogOut size={18} />
        </IconButton>
      )}
    </li>
  )
}
