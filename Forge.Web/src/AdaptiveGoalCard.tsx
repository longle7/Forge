import { useState } from 'react'
import { foodDaysPath, getFoodDays, saveProfile, type Profile, type WeighIn } from './api'
import { read, write } from './cache'
import { Card, Notice, plainButton, tintedButton } from './components'
import { addDays, dayLabel, weekday } from './dates'
import { adaptiveCalories, formatKcal } from './nutrition'
import { toDisplay } from './units'
import { useAction, usePolling } from './usePolling'
import { showWeight } from './workouts'

/** The day the card can come back, once you've answered it. Older versions saved that week's Monday, which hides nothing. */
export const DISMISSED_KEY = 'forge.adaptiveDismissed'

/**
 * "Adjust your goal?": when 3 weeks of food and weigh-ins say your calorie goal is off (see adaptiveCalories), offer
 * the next step to the goal they point to. Days that look half logged aren't counted, but you can say one is. Update
 * changes calories (the difference comes off or goes onto carbs) and hides the card for two weeks, so the next step
 * comes from food and weigh-ins since; Not Now hides it until next week.
 */
export function AdaptiveGoalCard({ profile: current, weighIns, today, onUpdated }: { profile: Profile; weighIns: WeighIn[] | undefined; today: string; onUpdated: () => void }) {
  // As it was when the card opened: a save that fails is still in memory, and trying it again isn't a second step.
  const [profile] = useState(current)
  const from = addDays(today, -21)
  const days = usePolling(() => getFoodDays(from, addDays(today, -1)), foodDaysPath(from, addDays(today, -1)))
  const [hiddenUntil, setHiddenUntil] = useState(() => read(DISMISSED_KEY) ?? '')
  const [counted, setCounted] = useState<string[]>([]) // days that looked half logged, but you said count
  const { busy, error, run } = useAction()
  if (!days.data || today < hiddenUntil) return null
  const advice = adaptiveCalories(days.data, weighIns, profile, today, counted)
  if (!advice) return counted.length ? <Notice>Counted. Your goal is about right as it is.</Notice> : null

  const change = advice.suggested - profile.calorieGoal
  const by = `(${change > 0 ? '+' : '−'}${formatKcal(Math.abs(change))})`
  const aWeek = Math.round(Math.abs(advice.trend) * 10) / 10
  const moved = toDisplay(aWeek) === 0 ? 'held steady' : `${advice.trend < 0 ? 'lost' : 'gained'} ${showWeight(aWeek)} a week`
  const hide = (until: string) => {
    write(DISMISSED_KEY, until)
    setHiddenUntil(until)
  }
  const update = () =>
    run(async () => {
      await saveProfile({ ...profile, calorieGoal: advice.suggested, carbsGoal: Math.max(0, profile.carbsGoal + Math.round(change / 4)) })
      hide(addDays(today, 14))
      onUpdated()
    })
  const notNow = () => hide(addDays(today, 7 - ((weekday(today) + 6) % 7))) // next Monday

  return (
    <Card>
      <p className="font-semibold">Adjust your goal?</p>
      <p aria-live="polite" className="mt-1 text-[15px] text-muted">
        Over 3 weeks you've eaten about {formatKcal(advice.average)} kcal a day and {moved}, so your maintenance is about {formatKcal(advice.maintenance)}. For
        your goal, that means {formatKcal(advice.target)} kcal a day
        {advice.suggested === advice.target ? ` ${by}` : `. That's a big change, so Forge goes there in steps: ${formatKcal(advice.suggested)} for now ${by}, then another look in 2 weeks`}.
      </p>
      {advice.leftOut.length > 0 && (
        <div className="mt-2 text-[15px]">
          <p className="text-muted">Not counted, because a meal you usually log is missing:</p>
          <div className="flex flex-wrap gap-x-4">
            {advice.leftOut.map((d) => (
              <button key={d.date} onClick={() => setCounted([...counted, d.date])} className={plainButton}>
                {`Count ${dayLabel(d.date, today)} (${formatKcal(d.calories)} kcal)`}
              </button>
            ))}
          </div>
        </div>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <div className="mt-3 flex items-center gap-2">
        <button onClick={update} disabled={busy} className={`flex-1 ${tintedButton}`}>
          {busy ? 'Updating…' : `Update to ${formatKcal(advice.suggested)}`}
        </button>
        <button onClick={notNow} className={plainButton}>
          Not Now
        </button>
      </div>
    </Card>
  )
}
