import { Crown, Disc3, LogOut, Package, UserMinus } from 'lucide-react'
import { useState } from 'react'
import { Redirect } from 'wouter'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Menu } from '../../components/Menu'
import { fieldClass } from '../../components/PasswordField'
import { PersonRow, smallButton } from '../../components/PersonRow'
import { Avatar } from '../../components/Profile'
import { toast } from '../../components/Toaster'
import { Button, Card, ExpandRow, howMany, List, Notice, Row, Screen, Section, Spinner, Switch, ToggleChip } from '../../components/ui'
import { useCloud } from '../../hooks/cloud'
import { useHousehold } from '../../hooks/household'
import { useCollectionMeta } from '../../hooks/useCollectionMeta'
import { useEdits } from '../../hooks/useEdits'
import { statusOf, whyNot, type CloudApi, type HouseholdState, type Housemate } from '../../lib/cloudApi'
import { andList, plural } from '../../lib/format'
import { NOBODY, startStylus } from '../../lib/household'
import { timeAgo } from '../../lib/time'
import { CopyChoices } from './ProfileArea'

const MOST = 6 // as worker/household has it

const about = (picture: string | null) => (picture ? JSON.stringify({ avatar: picture }) : null)
// what only the owner can do, to someone who's in it
const ownerOnly = (status?: number) =>
  status === 403 ? 'You don’t own the household anymore.' : status === 404 ? 'They aren’t in your household anymore.' : undefined

const detailOf = (m: Housemate) =>
  m.publishedAt === null ? 'Joined. Their records are on the way.' : `${plural(m.records, 'record')} · Updated ${timeAgo(m.publishedAt)}`

// The people you live with, whose records show beside yours. Inviting, joining, and leaving, and what
// they see of your collection.
export function Household() {
  const cloud = useCloud()
  const { state, others, change } = useHousehold()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [removing, setRemoving] = useState<string | null>(null)
  const [promoting, setPromoting] = useState<string | null>(null)

  if (!cloud.enabled) return <Redirect to="/account" replace />

  // whether it went through; why says what a refusal means
  const act = async (action: (api: CloudApi) => Promise<unknown>, why: (status?: number) => string | undefined = () => undefined) => {
    setError(null)
    setBusy(true)
    try {
      await change(action)
      return true
    } catch (e) {
      setError(why(statusOf(e)) ?? whyNot(e))
      return false
    } finally {
      setBusy(false)
    }
  }

  const { members, sent, invites } = state ?? NOBODY
  const mine = members.length > 0
  const owner = Boolean(members[0]?.you)

  return (
    <Screen title="Household" back="/account" width="narrow">
      {error && (
        <div className="mb-4">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      {leaving && (
        <ConfirmDialog
          title="Leave your household?"
          action="Leave"
          onConfirm={() => {
            setLeaving(false)
            act((api) => api.leaveHousehold())
          }}
          onCancel={() => setLeaving(false)}
        >
          You’ll stop seeing each other’s records.
        </ConfirmDialog>
      )}
      {removing && (
        <ConfirmDialog
          title={`Remove ${removing} from your household?`}
          action="Remove"
          onConfirm={() => {
            setRemoving(null)
            act((api) => api.removeHousemate(removing), ownerOnly)
          }}
          onCancel={() => setRemoving(null)}
        >
          You’ll stop seeing each other’s records.
        </ConfirmDialog>
      )}

      {promoting && (
        <ConfirmDialog
          title={`Make ${promoting} the owner?`}
          action="Make owner"
          onConfirm={async () => {
            setPromoting(null)
            if (await act((api) => api.makeOwner(promoting), ownerOnly)) toast(`${promoting} owns the household now`, { tone: 'success' })
          }}
          onCancel={() => setPromoting(null)}
        >
          They’ll be able to remove people, and you won’t.
        </ConfirmDialog>
      )}

      {!state ? (
        <Spinner />
      ) : (
        <>
          {invites.length > 0 && (
            <Section title={invites.length > 1 ? 'Invitations' : 'Invitation'}>
              {invites.map((i) => (
                <Card key={i.id} className="space-y-4">
                  <div className="flex items-center gap-3">
                    <Avatar src={i.picture ?? undefined} name={i.username} size="size-11" />
                    <div className="min-w-0">
                      <p className="truncate font-medium">{i.username} invited you</p>
                      <p className="text-sm text-stone-500">
                        {others.length ? 'Leave your household to join theirs.' : 'You’ll see each other’s records.'}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Button variant="secondary" disabled={busy} onClick={() => act((api) => api.respondHousehold(i.id, false))}>
                      Decline
                    </Button>
                    <Button
                      disabled={busy || others.length > 0}
                      onClick={async () => {
                        const joined = await act(
                          (api) => api.respondHousehold(i.id, true),
                          (code) =>
                            code === 404 ? 'That invitation isn’t open anymore.' : code === 409 ? 'That household is full.' : undefined,
                        )
                        if (joined) toast(`You’re in ${i.username}’s household`, { tone: 'success' })
                      }}
                    >
                      Join
                    </Button>
                  </div>
                </Card>
              ))}
            </Section>
          )}

          {!mine && !invites.length && (
            <p className="mb-6 px-1 text-stone-600 dark:text-stone-300">Share collections with people you live with.</p>
          )}

          {mine && (
            <Section title="People">
              <List>
                {members.map((m, n) => (
                  <PersonRow
                    key={m.username}
                    username={m.you ? `${m.username} (you)` : m.username}
                    about={about(m.picture)}
                    mark={n === 0 && others.length > 0 && <OwnerPill />}
                    detail={others.length ? detailOf(m) : undefined}
                    href={others.length ? `/?whose=${encodeURIComponent(m.username)}` : undefined}
                    link={others.length > 0}
                    action={
                      owner && !m.you ? (
                        <Menu
                          short
                          label={`More for ${m.username}`}
                          items={[
                            { label: 'Make owner', icon: <Crown size={18} />, disabled: busy, onSelect: () => setPromoting(m.username) },
                            {
                              label: 'Remove',
                              icon: <UserMinus size={18} />,
                              danger: true,
                              disabled: busy,
                              onSelect: () => setRemoving(m.username),
                            },
                          ]}
                        />
                      ) : undefined
                    }
                  />
                ))}
                {sent.map((s) => (
                  <PersonRow
                    key={s.username}
                    username={s.username}
                    about={null}
                    detail={`Invited ${timeAgo(s.since)}`}
                    link={false}
                    action={
                      <Button
                        variant="secondary"
                        className={smallButton}
                        disabled={busy}
                        onClick={() => act((api) => api.cancelInvite(s.username))}
                      >
                        Cancel
                      </Button>
                    }
                  />
                ))}
              </List>
            </Section>
          )}

          {members.length + sent.length < MOST && <InviteForm state={state} busy={busy} onInvite={act} />}
          {(mine || invites.length > 0) && (
            <WhatYouShare
              state={state}
              onError={(e) => setError(statusOf(e) === 409 ? 'Nobody else is in your household anymore.' : whyNot(e))}
            />
          )}

          {others.length > 0 && (
            <Section>
              <List>
                <Row icon={<LogOut size={20} />} label="Leave household" danger onClick={() => setLeaving(true)} />
              </List>
            </Section>
          )}
        </>
      )}
    </Screen>
  )
}

const OwnerPill = () => (
  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-700 dark:bg-stone-800 dark:text-stone-300">
    <Crown size={12} aria-hidden />
    Owner
  </span>
)

function InviteForm({
  state,
  busy,
  onInvite,
}: {
  state: HouseholdState
  busy: boolean
  onInvite: (action: (api: CloudApi) => Promise<unknown>, why: (status?: number) => string | undefined) => Promise<boolean>
}) {
  const cloud = useCloud()
  const [text, setText] = useState('')
  const who = text.trim().replace(/^@/, '')
  const known = [...state.members, ...state.sent].some((m) => m.username.toLowerCase() === who.toLowerCase())

  const submit = async () => {
    if (who.toLowerCase() === cloud.username.toLowerCase()) return toast('That’s you')
    if (known) return toast(`You’ve already invited ${who}`)
    const sent = await onInvite(
      (api) => api.inviteHousemate(who),
      (code) =>
        code === 404
          ? `Nobody called ${who} has a Platter account.`
          : code === 403
            ? 'Log in to Discogs again on this device first.'
            : code === 409
              ? `A household can have up to ${MOST} people.`
              : undefined,
    )
    if (sent) setText('')
  }

  return (
    <Section title="Invite someone">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (who && !busy) submit()
        }}
      >
        {/* a search field that doesn't say "username", or browsers offer to fill in your own sign-in */}
        <input
          type="search"
          enterKeyHint="send"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Their Discogs handle"
          placeholder="Their Discogs handle"
          maxLength={100}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          data-1p-ignore
          data-bwignore
          data-lpignore="true"
          className={`${fieldClass} [&::-webkit-search-cancel-button]:hidden`}
        />
        <Button type="submit" disabled={!who || busy} className="shrink-0">
          Invite
        </Button>
      </form>
    </Section>
  )
}

// Every record goes, apart from crates left out here, with whichever of its details are picked
function WhatYouShare({ state, onError }: { state: HouseholdState; onError: (e: unknown) => void }) {
  const { setSharing } = useHousehold()
  const meta = useCollectionMeta()
  const { sharing } = state
  const edit = useEdits(sharing, setSharing)
  const folders = meta.data?.folders ?? []
  const shown = folders.filter((f) => !sharing.hiddenCrates.includes(f.id))
  const toggleCrate = (id: number) =>
    edit((s) => ({
      ...s,
      hiddenCrates: s.hiddenCrates.includes(id) ? s.hiddenCrates.filter((c) => c !== id) : [...s.hiddenCrates, id],
    })).catch(onError)
  return (
    <Section title="What you share">
      <List>
        {folders.length > 1 && (
          <ExpandRow
            icon={<Package size={20} />}
            label="Crates"
            value={howMany(
              shown.map((f) => f.name),
              folders.map((f) => f.name),
            )}
          >
            <div className="flex flex-wrap gap-2 p-4">
              {folders.map((f) => (
                <ToggleChip key={f.id} on={shown.includes(f)} onClick={() => toggleCrate(f.id)}>
                  {f.name}
                </ToggleChip>
              ))}
            </div>
          </ExpandRow>
        )}
        <CopyChoices
          details={sharing.details}
          onChange={(change) => edit((s) => ({ ...s, details: change(s.details) }))}
          onError={onError}
        />
        {state.members.length > 1 && <StylusRow state={state} onError={onError} />}
      </List>
    </Section>
  )
}

// For people who play on the same turntable: one stylus, with everyone's hours on it
function StylusRow({ state, onError }: { state: HouseholdState; onError: (e: unknown) => void }) {
  const cloud = useCloud()
  const { change } = useHousehold()
  const [next, setNext] = useState<boolean | null>(null) // while it's being saved
  const on = next ?? Boolean(state.members.find((m) => m.you)?.stylus)
  const sharing = state.members.filter((m) => !m.you && m.stylus).map((m) => m.username)
  // each device would send only its own plays
  const unsynced = cloud.off.includes('plays')
  const detail = unsynced
    ? 'Turn on Plays in Synced data first'
    : sharing.length
      ? on
        ? `Shared with ${andList(sharing)}`
        : `${andList(sharing)} ${sharing.length > 1 ? 'share' : 'shares'} theirs`
      : undefined
  const set = async (want: boolean) => {
    setNext(want)
    try {
      await change((api) => (want ? startStylus(api) : api.saveStylus({ on: false })))
    } catch (e) {
      onError(e)
    }
    setNext(null)
  }
  return (
    <Row
      icon={<Disc3 size={20} />}
      label="Stylus hours"
      detail={detail}
      trailing={<Switch label="Stylus hours" checked={on} disabled={next !== null || (unsynced && !on)} onChange={set} />}
    />
  )
}
