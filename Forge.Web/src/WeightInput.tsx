import { useState, type InputHTMLAttributes } from 'react'
import { fromInputText, toInputText } from './units'

/**
 * A field for a draft's weight (text in pounds) that you type in your unit (Settings). What you type stays as you
 * typed it, so "22." on the way to "22.5" keeps its point even though it's the same weight as "22".
 */
export function WeightInput({ value, onChange, ...input }: { value: string; onChange: (lb: string) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [typed, setTyped] = useState({ text: toInputText(value), lb: value })
  // Changed from outside (filled in from last time as a set is checked off): show the new weight.
  if (typed.lb !== value) setTyped({ text: toInputText(value), lb: value })
  const change = (text: string) => {
    const lb = fromInputText(text)
    setTyped({ text, lb })
    onChange(lb)
  }
  return <input {...input} value={typed.text} onChange={(e) => change(e.target.value)} />
}
