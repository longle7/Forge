import { Card } from './components'
import { addDays, localDate } from './dates'
import { healthConnected, healthDaily, healthNights, healthSleep, NIGHT_ENDS, recovery, type RecoveryReading } from './health'
import { AllowHealthButton } from './HealthSettings'
import { useNow, usePolling } from './usePolling'
import { formatDuration } from './workouts'

/**
 * Progress's recovery card (iPhone app, with Apple Health connected): how ready you look today, from last night's heart
 * rate variability and heart rate against your usual, with last night's sleep and today's steps. Read from Health on this
 * phone; none of it leaves this phone. `onAllowed` runs once you've let Forge read more of Health.
 */
export function RecoveryCard({ onAllowed }: { onAllowed: () => void }) {
  return healthConnected() ? <RecoveryToday onAllowed={onAllowed} /> : null
}

// The 30 nights before last night are your usual (see `recovery`).
async function readToday(today: string, lastNight: string) {
  const monthAgo = addDays(lastNight, -30)
  const [hrv, heartRate, nights, steps] = await Promise.all([
    healthNights('heartRateVariabilitySDNN', monthAgo, lastNight),
    healthNights('heartRate', monthAgo, lastNight),
    healthSleep(today, today),
    healthDaily('stepCount', today, today),
  ])
  return {
    ...recovery({ hrv, heartRate }, lastNight),
    sleepMinutes: nights.find((night) => night.date === today)?.value,
    steps: steps.find((day) => day.date === today)?.value,
  }
}

function RecoveryToday({ onAllowed }: { onAllowed: () => void }) {
  const now = useNow(60_000)
  const today = localDate(now)
  const lastNight = now.getHours() < NIGHT_ENDS ? addDays(today, -1) : today // the night before, until this one is over
  const health = usePolling(() => readToday(today, lastNight), `health:recovery:${today}:${lastNight}`)
  if (!health.data) return null

  const { verdict, hrv, heartRate, sleepMinutes, steps } = health.data
  const sleepAndSteps = [sleepMinutes && `Slept ${formatDuration(sleepMinutes * 60_000)}`, steps && `${Math.round(steps).toLocaleString()} steps today`].filter(Boolean).join(' · ')
  return (
    <Card className="space-y-3">
      <div>
        <p className="text-[13px] font-semibold text-muted uppercase">Recovery</p>
        {verdict ? (
          <p className="mt-1 text-[28px] leading-tight font-bold">{verdict}</p>
        ) : (
          <p className="mt-1 text-[15px] text-muted">Wear your Apple Watch to bed: after 2 weeks, Forge compares each night, midnight to 6 AM, with your usual.</p>
        )}
        {hrv && <p className="text-[15px] text-muted">{againstUsual('HRV overnight', hrv, 'ms')}</p>}
        {heartRate && <p className="text-[15px] text-muted">{againstUsual('Heart rate overnight', heartRate, 'bpm')}</p>}
        {sleepAndSteps && <p className="text-[15px] text-muted">{sleepAndSteps}</p>}
      </div>
      <AllowHealthButton
        onAllowed={() => {
          health.reload()
          onAllowed()
        }}
      />
    </Card>
  )
}

/** "HRV overnight 38 ms, usual 45–62" */
const againstUsual = (name: string, reading: RecoveryReading, unit: string) => `${name} ${Math.round(reading.today)} ${unit}, usual ${Math.round(reading.low)}–${Math.round(reading.high)}`
