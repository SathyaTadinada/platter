import type { ReactNode } from 'react'
import { Button, Card, ExternalLink, Section, Switch } from './ui'

// A scrobbling service that's connected: whose account it is, and whether plays go to it
export function Connected({
  service,
  user,
  href,
  enabled,
  problem,
  onChange,
  onDisconnect,
}: {
  service: string
  user: string
  href: string
  enabled: boolean
  problem?: ReactNode // shows instead of the switch
  onChange: (on: boolean) => void
  onDisconnect: () => void
}) {
  const label = `Send plays to ${service}`
  return (
    <Section>
      <Card className="space-y-4">
        <p>
          Connected as{' '}
          <ExternalLink href={href} className="font-medium">
            {user}
          </ExternalLink>
        </p>
        {problem || (
          <label className="flex items-center justify-between gap-3">
            <span>{label}</span>
            <Switch label={label} checked={enabled} onChange={onChange} />
          </label>
        )}
        <Button variant="secondary" className="w-full" onClick={onDisconnect}>
          Disconnect
        </Button>
      </Card>
    </Section>
  )
}
