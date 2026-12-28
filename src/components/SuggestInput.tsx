import { useId, type InputHTMLAttributes } from 'react'
import { inline } from './ui'

// A text field in a row of details, offering what's been typed in it before
export function SuggestInput({
  label,
  suggestions,
  onChange,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange'> & { label: string; suggestions: string[]; onChange: (text: string) => void }) {
  const id = useId()
  return (
    <>
      <input
        aria-label={label}
        placeholder="Add"
        autoComplete="off"
        {...props}
        onChange={(e) => onChange(e.target.value)}
        list={suggestions.length ? id : undefined}
        className={inline}
      />
      {suggestions.length > 0 && (
        <datalist id={id}>
          {suggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
    </>
  )
}
