import { HeaderButton } from './ui'

// In a page's header while records on it are being picked
export function SelectActions({ allOn, onAll, onDone }: { allOn: boolean; onAll: () => void; onDone: () => void }) {
  return (
    <>
      <HeaderButton onClick={onAll}>{allOn ? 'Select none' : 'Select all'}</HeaderButton>
      <HeaderButton onClick={onDone} className="flex font-semibold!">
        Done
      </HeaderButton>
    </>
  )
}
