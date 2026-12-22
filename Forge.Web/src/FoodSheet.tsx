import { useState } from 'react'
import { MEALS, type FoodPortion, type Meal, type Micros, type Nutrition } from './api'
import { dangerButton, field, Notice, plainButton, Segmented, Sheet, tapArea } from './components'
import { haptic } from './notify'
import { foodUnits, formatKcal, isWeight, measuredFood, MICROS } from './nutrition'
import { decimalText } from './units'
import { useAction } from './usePolling'

export type FoodChoice = Nutrition & Micros & { name: string; brand?: string | null; serving: string; grams?: number | null; portions?: FoodPortion[] | null }

const QUICK_SERVINGS = [0.5, 1, 1.5, 2]

/**
 * Log a food (from search or recent), or edit a logged one: how much, which meal, and what that comes to. A food whose
 * grams are known can be measured in any of its portions or in grams ("150 g"); others in servings.
 * `onSubmit` gets the food as it's logged (see measuredFood) and saves it; the owner closes the sheet (and refreshes)
 * when it resolves. A rejection shows its message here.
 */
export function FoodSheet({ title, food, initialServings = 1, initialMeal, submitLabel, onSubmit, onDelete, onClose }: {
  title: string
  food: FoodChoice
  initialServings?: number
  initialMeal: Meal
  submitLabel: string
  onSubmit: (food: FoodChoice & { servings: number }, meal: Meal) => Promise<void>
  onDelete?: () => Promise<void>
  onClose: () => void
}) {
  const [servings, setServings] = useState(String(initialServings))
  const units = foodUnits(food)
  const [unit, setUnit] = useState(units[0])
  const [meal, setMeal] = useState(initialMeal)
  const action = useAction()
  const { busy, error } = action
  // A save or delete closes the sheet (the owner does that); in the iPhone app you feel that it went through.
  const run = (save: () => Promise<void>) =>
    action.run(async () => {
      await save()
      void haptic('success')
    })
  const amount = Number(servings)
  const byWeight = unit !== undefined && isWeight(unit)
  const valid = amount > 0 && amount <= (byWeight ? 5000 : 100)
  const logged = measuredFood(food, unit, valid ? amount : 0)
  // A new unit starts at one of it, or the serving's weight in grams.
  const chooseUnit = (label: string) => {
    const next = units.find((u) => u.label === label)!
    setUnit(next)
    setServings(String(isWeight(next) ? Math.round(food.grams!) : 1))
  }

  return (
    <Sheet
      title={title}
      onClose={onClose}
      action={
        <button onClick={() => run(() => onSubmit(logged, meal))} disabled={!valid || busy} className={plainButton}>
          {submitLabel}
        </button>
      }
    >
      <div>
        <p className="text-[20px] leading-snug font-semibold">{food.name}</p>
        <p className="text-[15px] text-muted">
          {food.brand ? `${food.brand} · ` : ''}
          {food.serving}
        </p>
      </div>

      <div className="flex items-end gap-2">
        <label className="block flex-1">
          <span className="text-[15px] text-muted">{unit ? 'Amount' : 'Servings'}</span>
          <input value={servings} onChange={(e) => setServings(decimalText(e.target.value))} inputMode="decimal" className={`${field} text-center text-[22px] font-semibold`} />
        </label>
        {unit && (
          <div className="w-2/5">
            <select value={unit.label} onChange={(e) => chooseUnit(e.target.value)} aria-label="Unit" className={field}>
              {units.map((u) => (
                <option key={u.label} value={u.label}>
                  {u.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      {!byWeight && (
        <div className="flex gap-2">
          {QUICK_SERVINGS.map((n) => (
            <button key={n} type="button" onClick={() => setServings(String(n))} className={`${tapArea} min-h-9 flex-1 rounded-full text-[15px] font-semibold ${amount === n ? 'bg-coral/15 text-coral-ink' : 'bg-surface text-muted'}`}>
              {n}
            </button>
          ))}
        </div>
      )}

      <Segmented label="Meal" options={MEALS.map((m) => ({ value: m.id, label: m.label }))} value={meal} onChange={setMeal} />

      <div className="grid grid-cols-4 gap-2 rounded-2xl bg-surface p-3 text-center">
        {[
          ['Calories', formatKcal(logged.calories * logged.servings)],
          ['Protein', `${Math.round(logged.protein * logged.servings)} g`],
          ['Carbs', `${Math.round(logged.carbs * logged.servings)} g`],
          ['Fat', `${Math.round(logged.fat * logged.servings)} g`],
        ].map(([label, value]) => (
          <div key={label}>
            <p className="text-[17px] font-semibold tabular-nums">{value}</p>
            <p className="text-[13px] text-muted">{label}</p>
          </div>
        ))}
      </div>
      {MICROS.some((m) => food[m.key] != null) && (
        <p className="-mt-2 text-center text-[13px] text-muted tabular-nums">
          {MICROS.filter((m) => food[m.key] != null)
            .map((m) => `${m.label} ${Math.round(logged[m.key]! * logged.servings)} ${m.unit}`)
            .join(' · ')}
        </p>
      )}

      {error && <Notice tone="error">{error}</Notice>}
      {onDelete && (
        <button onClick={() => run(onDelete)} disabled={busy} className={dangerButton}>
          Delete
        </button>
      )}
    </Sheet>
  )
}
