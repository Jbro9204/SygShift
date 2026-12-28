import { useId } from 'react'

export function TestAccessHours({ disabled, value, onChange }: {
  disabled: boolean
  value: string
  onChange: (value: string) => void
}) {
  const hint = useId()
  return <div>
    <label>
      <span>Access hours</span>
      <input type="number" inputMode="numeric" name="activationHours" aria-describedby={hint}
        min={1} max={168} step={1} required disabled={disabled} value={value}
        onChange={event => onChange(event.target.value)} />
    </label>
    <p className="form-note" id={hint}>Enter 1–168 whole hours. Access ends automatically in both apps.</p>
  </div>
}
