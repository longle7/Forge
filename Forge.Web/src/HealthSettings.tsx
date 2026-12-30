import { useEffect, useState } from 'react'
import { read, write } from './cache'
import { Card, Group, Notice, plainButton, tintedButton } from './components'
import { connectHealth, disconnectHealth, HEALTH_PROMPT_KEY, healthConnected, healthNeedsAccess, healthSupported, lastHealthSync, requestHealthAccess, syncHealth } from './health'
import { useAction } from './usePolling'
import { plural } from './workouts'

/** Settings → Apple Health (iPhone app only): connect, sync now, and how to stop. */
export function HealthSettings() {
  const [connected, setConnected] = useState(healthConnected)
  const [result, setResult] = useState<string>()
  const { busy, error, run } = useAction()
  const synced = lastHealthSync()

  const said = (count: number) => setResult(count ? `Brought in ${plural(count, 'workout')}.` : 'Up to date.')
  const connect = () =>
    run(async () => {
      try {
        said(await connectHealth())
      } finally {
        setConnected(healthConnected()) // it is once allowed, even when the first sync fails
      }
    })
  const syncNow = () => run(async () => said(await syncHealth(true)))
  const disconnect = () => {
    disconnectHealth()
    write(HEALTH_PROMPT_KEY, '1') // you chose to stop: Home doesn't ask again
    setConnected(false)
    setResult(undefined)
  }

  return (
    <Group
      title="Apple Health"
      footer={
        connected
          ? 'Forge brings in new workouts and weigh-ins when you open it. To stop Forge reading Health entirely, open the Health app → Sharing → Apps → Forge.'
          : 'Bring in workouts from your Apple Watch and other apps with their calories and heart rate, and weigh-ins from a smart scale. Forge also reads your overnight heart rate, heart rate variability, sleep, and steps to show your recovery and activity; those stay on this iPhone. Forge only reads from Health; it never writes to it.'
      }
    >
      <div className="space-y-2 p-4">
        {connected ? (
          <>
            <p className="text-[15px] text-muted">{synced ? `Last synced ${new Date(synced).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'Not synced yet'}</p>
            <AllowHealthButton />
            <button onClick={syncNow} disabled={busy} className={`w-full ${tintedButton}`}>
              {busy ? 'Syncing…' : 'Sync Now'}
            </button>
            <button onClick={disconnect} disabled={busy} className={`-ml-1 ${plainButton}`}>
              Stop Syncing on This iPhone
            </button>
          </>
        ) : (
          <button onClick={connect} disabled={busy} className={`w-full ${tintedButton}`}>
            {busy ? 'Connecting…' : 'Connect Apple Health'}
          </button>
        )}
        {result && !error && <p role="status" className="text-[15px] text-muted">{result}</p>}
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </Group>
  )
}

/**
 * For people who connected before Forge read sleep, steps, recovery, and weight: asks Health about just those. Shows
 * only while Health has something to ask; `onAllowed` runs once you've answered.
 */
export function AllowHealthButton({ onAllowed }: { onAllowed?: () => void }) {
  const [needed, setNeeded] = useState(false)
  const { busy, error, run } = useAction()
  useEffect(() => {
    healthNeedsAccess().then(setNeeded, () => {}) // can't tell: no button
  }, [])

  const allow = () =>
    run(async () => {
      await requestHealthAccess()
      setNeeded(false)
      onAllowed?.()
    })

  if (!needed) return null
  return (
    <>
      <button onClick={allow} disabled={busy} className={`w-full ${tintedButton}`}>
        Allow Sleep, Steps &amp; Recovery
      </button>
      {error && <Notice>{error}</Notice>}
    </>
  )
}

/**
 * Home's "Connect your Apple Watch" card: on the iPhone, until Health is connected. Connect shows Apple Health's
 * permission sheet and brings in your workouts; Not Now hides the card on this phone (Settings → Apple Health still
 * connects).
 */
export function ConnectHealthCard() {
  const [hidden, setHidden] = useState(() => !healthSupported() || healthConnected() || read(HEALTH_PROMPT_KEY) === '1')
  const [result, setResult] = useState<string>()
  const { busy, error, run } = useAction()
  if (hidden && !result) return null

  const connect = () =>
    run(async () => {
      const count = await connectHealth()
      setResult(count ? `Connected. Brought in ${plural(count, 'workout')}.` : 'Connected. New Watch workouts come in when you open Forge.')
      setHidden(true)
    })
  const notNow = () => {
    write(HEALTH_PROMPT_KEY, '1')
    setHidden(true)
  }

  if (result) return <Notice>{result}</Notice>
  return (
    <Card>
      <p className="font-semibold">Connect your Apple Watch</p>
      <p className="mt-1 text-[15px] text-muted">Bring in your Watch workouts with their calories and heart rate. Forge reads from Apple Health and never writes to it.</p>
      {error && (
        <div className="mt-3">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      <div className="mt-3 flex items-center gap-2">
        <button onClick={connect} disabled={busy} className={`flex-1 ${tintedButton}`}>
          {busy ? 'Connecting…' : 'Connect Apple Health'}
        </button>
        <button onClick={notNow} disabled={busy} className={plainButton}>
          Not Now
        </button>
      </div>
    </Card>
  )
}
