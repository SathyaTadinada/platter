import { useState } from 'react'
import { Button, fieldClass } from '../../components/ui'
import { digitsOnly, formatBarcodeInput } from '../../lib/barcode'

// A barcode typed in, for when it can't be scanned. inline: the button beside the field
export function ManualBarcode({
  label,
  button,
  onSubmit,
  inline,
}: {
  label: string
  button: string
  onSubmit: (code: string) => void
  inline?: boolean
}) {
  const [value, setValue] = useState('')
  const code = digitsOnly(value)
  return (
    <form
      className={inline ? 'flex items-end gap-2' : 'space-y-2'}
      onSubmit={(e) => {
        e.preventDefault()
        if (code.length < 8) return
        onSubmit(code)
        setValue('')
      }}
    >
      <label className={inline ? 'block min-w-0 flex-1' : 'block'}>
        <span className="mb-1 block text-sm font-medium">{label}</span>
        <input
          value={value}
          onChange={(e) => setValue(formatBarcodeInput(e.target.value))}
          inputMode="numeric"
          autoComplete="off"
          placeholder="e.g. 5 012394 144777"
          className={fieldClass}
        />
      </label>
      <Button type="submit" className={inline ? '' : 'w-full'} disabled={code.length < 8}>
        {button}
      </Button>
    </form>
  )
}
