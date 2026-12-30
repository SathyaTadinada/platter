import { Share } from 'lucide-react'
import { copyText, toast } from './Toaster'
import { IconButton } from './ui'

// The system share sheet where there is one (phones, Safari), otherwise copy the link
export async function shareLink(url: string, title: string) {
  if (!navigator.share) return copyText(url, 'Link copied')
  try {
    await navigator.share({ title, url })
  } catch (e) {
    if ((e as Error).name !== 'AbortError') toast('Couldn’t share that', { tone: 'error' })
  }
}

export function ShareButton({ url, title, label }: { url: string; title: string; label: string }) {
  return (
    <IconButton label={label} onClick={() => shareLink(url, title)}>
      <Share size={20} />
    </IconButton>
  )
}
