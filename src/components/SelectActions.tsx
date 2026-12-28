// In a page's header while records on it are being picked
export function SelectActions({ allOn, onAll, onDone }: { allOn: boolean; onAll: () => void; onDone: () => void }) {
  return (
    <>
      <button type="button" onClick={onAll} className="rounded-lg px-2 py-1.5 text-sm font-medium">
        {allOn ? 'Select none' : 'Select all'}
      </button>
      <button type="button" onClick={onDone} className="rounded-lg px-2 py-1.5 text-sm font-semibold">
        Done
      </button>
    </>
  )
}
