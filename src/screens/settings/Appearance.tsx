import { Check, MonitorSmartphone, Moon, Sun } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Haptic } from '../../components/Haptic'
import { Segmented, Switch, cardClass } from '../../components/ui'
import { ACCENTS, getAccent, setAccent, type AccentId } from '../../lib/accent'
import { hapticsOn, hasHaptics, setHaptics, subscribeHaptics } from '../../lib/haptics'
import { getTheme, setTheme, type Theme } from '../../lib/theme'

export function Appearance() {
  const [accent, setLocal] = useState<AccentId>(getAccent)
  const [theme, setThemeLocal] = useState<Theme>(getTheme)
  const haptics = useSyncExternalStore(subscribeHaptics, hapticsOn)
  // changed on another device
  useEffect(() => {
    const update = () => {
      setLocal(getAccent())
      setThemeLocal(getTheme())
    }
    window.addEventListener('platter-prefs', update)
    return () => window.removeEventListener('platter-prefs', update)
  }, [])
  return (
    <div className={`${cardClass} space-y-4 p-4`}>
      <Segmented
        label="Theme"
        card
        value={theme}
        onChange={(t) => {
          setTheme(t)
          setThemeLocal(t)
        }}
        options={[
          { value: 'system', label: 'System', icon: <MonitorSmartphone size={16} aria-hidden /> },
          { value: 'light', label: 'Light', icon: <Sun size={16} aria-hidden /> },
          { value: 'dark', label: 'Dark', icon: <Moon size={16} aria-hidden /> },
        ]}
      />
      <div role="radiogroup" aria-label="Accent color" className="grid grid-cols-5 gap-3 sm:grid-cols-10">
        {ACCENTS.map((a) => (
          <button
            key={a.id}
            type="button"
            role="radio"
            aria-checked={accent === a.id}
            aria-label={a.label}
            title={a.label}
            onClick={() => {
              setAccent(a.id)
              setLocal(a.id)
            }}
            className={`relative flex aspect-square w-full items-center justify-center rounded-full bg-accent hover:scale-105 ${
              accent === a.id ? 'ring-2 ring-stone-900 ring-offset-2 ring-offset-white dark:ring-white dark:ring-offset-stone-900' : ''
            }`}
            data-accent={a.id}
          >
            {accent === a.id && <Check size={18} strokeWidth={3} className="text-accent-fg" aria-hidden />}
            <Haptic silent={accent === a.id} />
          </button>
        ))}
      </div>
      {hasHaptics && (
        <div className="flex items-center justify-between gap-3">
          Haptics
          <Switch label="Haptics" checked={haptics} onChange={setHaptics} />
        </div>
      )}
    </div>
  )
}
