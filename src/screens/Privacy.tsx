import type { ReactNode } from 'react'
import { endsPage, ExternalLink, Screen } from '../components/ui'
import { useSession } from '../hooks/session'
import { REPO } from '../lib/repo'

// The privacy policy, in full. About has the short version. Whatever Platter's server starts to keep,
// or stops keeping, belongs here too, with a new date.
const UPDATED = 'December 30, 2026'
const CONTACT = 'privacy@tadinada.com'

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="mb-8 space-y-3 lg:last:mb-6">
    <h2 className="text-lg font-semibold">{title}</h2>
    {children}
  </section>
)

const Points = ({ items }: { items: [name: string, text: ReactNode][] }) => (
  <ul className="list-disc space-y-2 pl-5">
    {items.map(([name, text]) => (
      <li key={name}>
        <strong className="font-semibold">{name}:</strong> {text}
      </li>
    ))}
  </ul>
)

export function Privacy() {
  const { session } = useSession()
  return (
    <Screen title="Privacy policy" back={session ? '/settings' : '/'} width="wide">
      <div
        className={`px-1 leading-relaxed lg:grid lg:grid-cols-2 lg:gap-x-12 text-stone-700 dark:text-stone-300 [&_h2]:text-stone-900 dark:[&_h2]:text-stone-100 ${endsPage}`}
      >
        <div>
          <div className="mb-8 space-y-3">
            <p className="text-sm text-stone-500">Last updated {UPDATED}</p>
            <p>
              Platter has no ads, no analytics in the app, and nothing to sell. It keeps what it needs to work, and that stays on your
              device unless you create a Platter account, which is optional.
            </p>
            <p>
              This covers platter.tadinada.com, which is run by Sathya Tadinada. Platter is open source, so other people can run their own
              copies, and they’re responsible for those.
            </p>
          </div>

          <Part title="Without a Platter account">
            <p>
              Your collection, plays, and settings are kept in this browser, and nothing about them is stored on Platter’s server. The
              collection itself lives on Discogs, and Platter gets it from there directly.
            </p>
            <p>
              If you log in with Discogs, Platter’s server signs each request. For that it gets your Discogs sign-in and the address being
              requested, and it doesn’t store or log either one. Photos you scan are read on your device and never uploaded.
            </p>
            <p>
              If you reserve a gift from someone’s wantlist, Platter’s server keeps which record it is, and a scrambled form of a random
              code from your browser, so you can undo it there. Asking for a record with someone’s Record Requests link works the same way.
              Neither one keeps who you are, even if you have an account.
            </p>
          </Part>

          <Part title="With a Platter account">
            <p>Platter’s server also keeps these, so they’re the same on all your devices:</p>
            <Points
              items={[
                ['Your account', 'your Discogs username and user ID, and when you joined.'],
                [
                  'Ways to sign in',
                  'your passkeys’ public keys, and a scrambled form of your password if you set one. The password itself is never sent.',
                ],
                [
                  'Your Discogs sign-in',
                  'only if you turn on “Sign in without Discogs” for a password or passkey. It’s encrypted in your browser first, and only that password or passkey opens it, so Platter can’t read it. Turning that off or removing the passkey deletes the copy, and changing the password replaces it.',
                ],
                ['Your devices', 'each one’s name, type, and when it was last used.'],
                [
                  'What you sync',
                  'plays and your notes on them, value history, covers you picked, the batch, settings, recent searches, and scrobbling connections. You can switch these off, which deletes them from the server.',
                ],
                ['Album details', 'album years, record lengths, and barcodes for records you’ve come across. These always sync.'],
                [
                  'Your profile',
                  'only what you choose to show, along with who you follow and who you’ve blocked. It’s private until you change it.',
                ],
                [
                  'Your household',
                  'who’s in it, your records apart from crates you hide, and the details you choose to share. If you share a stylus, that’s your hours on it, its model, its price, and the ones before it. Your records are sent when you invite someone or join, and only people in the household can see them.',
                ],
                [
                  'Record Requests',
                  'while it’s open, a list of the records you opened it with, and what guests ask for. The list has titles, artists, years, formats, and covers. A printed code is kept too, encrypted.',
                ],
              ]}
            />
            <p>
              When you create an account or add a device, the server uses your Discogs sign-in once to check who you are, and doesn’t keep
              it.
            </p>
          </Part>

          <Part title="Why it’s kept">
            <p>
              Platter uses this data only to run your account, profile, and household. It uses your IP address briefly to limit how many
              requests can be made, which protects the server from abuse, and doesn’t store it. Your data is never sold, or used for ads or
              tracking.
            </p>
          </Part>
        </div>
        <div>
          <Part title="Who can see it">
            <Points
              items={[
                ['Other people', 'only what you show on your profile or share with your household.'],
                [
                  'Gifts you reserve',
                  'visitors to that profile see that the record is taken. Its owner can choose to see that too, and nobody is told who took it.',
                ],
                [
                  'Record Requests',
                  'anyone with the link or a printed code sees the list and what’s been asked for while it’s open, but not whose it is.',
                ],
                [
                  'Whoever runs Platter',
                  'can read what’s on the server, apart from a Discogs sign-in kept with your password or passkey, but only does to keep it working or to help you. Scrobbling connections are encrypted in the database. Platter’s admins can see your username, ways to sign in, devices, and last visit.',
                ],
                [
                  'Cloudflare',
                  <>
                    hosts Platter and its database, which is in the western United States. Like any host, it handles your IP address and
                    requests, and it does its own security checks. Its{' '}
                    <ExternalLink href="https://www.cloudflare.com/privacypolicy/">privacy policy</ExternalLink> covers that.
                  </>,
                ],
              ]}
            />
          </Part>

          <Part title="Other services">
            <p>
              Your browser contacts these directly, so they see your IP address and what’s being asked for. Each has its own privacy policy.
            </p>
            <Points
              items={[
                ['Discogs', 'for your collection, searches, prices, and pictures. Some profile pictures come from Gravatar.'],
                ['MusicBrainz and the Cover Art Archive', 'for barcodes Discogs doesn’t know.'],
                ['Apple', 'to find an album when you open a link to listen to it.'],
                [
                  'ListenBrainz and Last.fm',
                  'if you connect them, to send them your plays. Last.fm’s go through Platter’s server first to be signed, and it doesn’t keep them.',
                ],
              ]}
            />
          </Part>

          <Part title="How long it’s kept">
            <Points
              items={[
                ['Your account', 'until you delete it. Accounts aren’t deleted for being unused.'],
                ['Your household’s records', 'until you leave. An invitation nobody answers ends after 14 days.'],
                ['Gifts you reserve', 'until you undo it or 90 days pass. The owner can also clear them.'],
                ['Record Requests', 'until you end it, or for 4 hours. A printed code is kept until you replace it.'],
                ['Backups', 'Cloudflare can restore the database for up to 7 days, so anything deleted is gone for good after that.'],
                [
                  'This browser',
                  'signing out clears it, except for your preferences and album details, which you can choose to delete too.',
                ],
              ]}
            />
          </Part>

          <Part title="Your choices">
            <p>In Settings, under Platter account, you can:</p>
            <ul className="list-disc space-y-2 pl-5">
              <li>switch off what syncs</li>
              <li>change or turn off your profile</li>
              <li>choose what your household sees, or leave it</li>
              <li>sign out other devices</li>
              <li>delete your account and everything the server keeps for it</li>
            </ul>
            <p>
              Back up in Settings saves a file with your plays, value history, settings, and the rest of what Platter keeps on your device.
              You can also ask for a copy of everything the server has about you, ask for it to be corrected or deleted, or object to how
              it’s used. Depending on where you live, you may have the right to complain to your data protection authority too.
            </p>
            <p>Deleting your Platter account doesn’t change anything on Discogs.</p>
          </Part>

          <Part title="Questions and changes">
            <p>
              For anything about your data, email{' '}
              <a href={`mailto:${CONTACT}`} className="underline underline-offset-2">
                {CONTACT}
              </a>
              .
            </p>
            <p>
              If this policy changes, the date at the top does too, and <ExternalLink href={REPO}>GitHub</ExternalLink> has every earlier
              version.
            </p>
          </Part>
        </div>
      </div>
    </Screen>
  )
}
