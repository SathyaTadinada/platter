import { Switch, cardClass } from '../../components/ui'

// Whether a password or passkey gets a new device in by itself
export function AloneSwitch({
  way,
  checked,
  onChange,
}: {
  way: 'password' | 'passkey'
  checked: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <div className={`${cardClass} flex items-center gap-4 p-4`}>
      <div className="min-w-0 flex-1">
        <p>Sign in without Discogs</p>
        <p className="mt-0.5 text-sm text-stone-500">Sign in to Platter with just this {way}, no Discogs login needed.</p>
      </div>
      <Switch label="Sign in without Discogs" checked={checked} onChange={onChange} />
    </div>
  )
}
