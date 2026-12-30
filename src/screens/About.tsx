import { Camera, Cloud, Eye, KeyRound, LogOut, Plug, ShieldCheck, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { ExternalLink, Screen, Section, cardClass } from '../components/ui'
import { useSession } from '../hooks/session'
import { REPO } from '../lib/repo'

// In pairs of about the same length, since they sit side by side on wide screens
const PRIVACY: { icon: ReactNode; title: string; text: ReactNode }[] = [
  {
    icon: <ShieldCheck size={20} />,
    title: 'No tracking',
    text: 'No ads, and no analytics in the app. A Platter account is optional.',
  },
  {
    icon: <Camera size={20} />,
    title: 'Photos',
    text: (
      <>
        Photos are read on your device with <ExternalLink href="https://github.com/zxing-cpp/zxing-cpp">ZXing</ExternalLink> and{' '}
        <ExternalLink href="https://tesseract.projectnaptha.com">Tesseract</ExternalLink>, and are never uploaded.
      </>
    ),
  },
  {
    icon: <KeyRound size={20} />,
    title: 'Log in with Discogs',
    text: 'Your Discogs sign-in is saved in this browser, and Platter talks to Discogs directly. If you log in with Discogs, Platter’s server signs each request without storing your key or seeing the response. With a Platter account, it also checks who you are once on each new device.',
  },
  {
    icon: <Cloud size={20} />,
    title: 'Platter account',
    text: 'An account stores your plays, value history, covers, batch, settings, and scrobbling connections on Platter’s server so they sync between devices. It also lets you share a profile, open Record Requests, and share your records and stylus with your household. To get back in, log in with Discogs, or use a password or passkey that keeps your Discogs sign-in, encrypted so only that opens it.',
  },
  {
    icon: <Plug size={20} />,
    title: 'Other services',
    text: 'If Discogs doesn’t recognize a barcode, Platter checks MusicBrainz and the Cover Art Archive. It contacts Apple, ListenBrainz, and Last.fm only if you use them.',
  },
  {
    icon: <LogOut size={20} />,
    title: 'Signing out',
    text: 'Signing out clears Platter’s data from this browser, except for your preferences and album details, like years, lengths, and credits. You can choose to delete those too. Anything synced stays in your Platter account.',
  },
  {
    icon: <Eye size={20} />,
    title: 'Who can see it',
    text: 'Other people see only what you choose to share. Whoever runs Platter’s server can read what’s synced, apart from scrobbling connections, which are encrypted.',
  },
  {
    icon: <Trash2 size={20} />,
    title: 'Deleting it',
    text: 'Turn off what you don’t want synced, or delete your account, and it’s gone from backups within 7 days. Album years, record lengths, and barcodes always sync.',
  },
]

export function About() {
  const { session } = useSession()
  return (
    <Screen title="About Platter" back={session ? '/settings' : '/'} width="wide">
      <Section>
        <p className="text-lg text-stone-700 dark:text-stone-300">
          Scan a record’s barcode to add it to your Discogs collection. Platter is free and open source.
        </p>
      </Section>

      <Section title="Privacy" link={{ label: 'Privacy policy', href: '/privacy' }}>
        <ul className="grid gap-3 sm:grid-cols-2">
          {PRIVACY.map((p) => (
            <li key={p.title} className={`${cardClass} flex gap-3 p-4`}>
              <span className="mt-0.5 shrink-0 text-accent">{p.icon}</span>
              <div className="min-w-0">
                <h3 className="font-medium">{p.title}</h3>
                <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">{p.text}</p>
              </div>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Source">
        <p className="text-sm">
          The code is on GitHub at{' '}
          <ExternalLink href={REPO} className="break-words">
            github.com/SathyaTadinada/platter
          </ExternalLink>{' '}
          under the MIT license.
        </p>
      </Section>

      <Section>
        <p className="text-xs text-stone-500">
          This application uses Discogs’ API but is not affiliated with, sponsored or endorsed by Discogs. ‘Discogs’ is a trademark of Zink
          Media, LLC.
        </p>
      </Section>
    </Screen>
  )
}
