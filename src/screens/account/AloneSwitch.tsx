import { Switch } from '../../components/ui'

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
    <div className="flex items-center gap-4 rounded-2xl bg-white p-4 ring-1 ring-stone-200 dark:bg-stone-900 dark:ring-stone-800">
      <div className="min-w-0 flex-1">
        <p>Sign in without Discogs</p>
        <p className="mt-0.5 text-sm text-stone-500">Saves your Discogs sign-in, encrypted so only this {way} opens it.</p>
      </div>
      <Switch label="Sign in without Discogs" checked={checked} onChange={onChange} />
    </div>
  )
}
