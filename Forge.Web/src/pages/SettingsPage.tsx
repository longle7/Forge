import { Fragment, useState } from 'react'
import { getProfile } from '../api'
import { DISMISSED_KEY } from '../AdaptiveGoalCard'
import { write } from '../cache'
import { removeKey } from '../claudeKey'
import { ClaudeKeySettings } from '../ClaudeKeySettings'
import { dangerButton, Group, Notice, Page, Row, Segmented } from '../components'
import { saveDraft } from '../draft'
import { EQUIPMENT_KEY } from '../equipment'
import { EquipmentSettings } from '../EquipmentSettings'
import { ExportSettings } from '../ExportSettings'
import { REMINDERS_KEY } from '../habits'
import { forgetHealth, healthSupported } from '../health'
import { HealthSettings } from '../HealthSettings'
import { endWorkout } from '../liveActivity'
import { notifyRestEnd, remindHabits } from '../notify'
import { formatKcal } from '../nutrition'
import { eraseAll } from '../store'
import { loadUnit, saveUnit, UNIT_KEY, type Unit } from '../units'
import { usePolling } from '../usePolling'

/**
 * Settings (from the person button on Home): goals, units, your equipment, your Claude API key, export,
 * Erase All Data, the legal pages, and the version.
 */
export default function SettingsPage() {
  const [message, setMessage] = useState<string>()
  const [erasing, setErasing] = useState(false)
  const [erases, setErases] = useState(0) // the settings below start over after each, to show what's left of them
  const profile = usePolling(getProfile, '/profile')

  // Everything Forge keeps on this phone goes; there's no copy anywhere else.
  const eraseEverything = async () => {
    if (!confirm("Erase everything you've logged in Forge on this phone? There's no other copy, so this can't be undone. Back up your data first if you want to keep it.")) return
    setErasing(true)
    setMessage(undefined)
    forgetHealth() // first, so a sync that's under way stops and brings nothing back
    // One part failing (the phone's full) doesn't stop the rest: your key still goes, and Health brings nothing back.
    const failed = (await Promise.allSettled([eraseAll(), removeKey()])).find((part) => part.status === 'rejected')
    // The workout in progress, with its "Rest is up" reminder and its Live Activity.
    saveDraft(undefined)
    void notifyRestEnd(undefined)
    void endWorkout()
    for (const key of ['forge.rest', 'forge.scanConsent', 'forge.foodTab', 'forge.foodVerifiedOnly', DISMISSED_KEY, EQUIPMENT_KEY, UNIT_KEY, REMINDERS_KEY]) write(key, null)
    remindHabits([]) // takes back the ones already scheduled
    // What the old server version left behind (its sign-in, unsent saves, ID, and cached copies of your data).
    for (const key of ['forge.token', 'forge.outbox', 'forge.userId', ...Object.keys(localStorage).filter((k) => k.startsWith('forge.cache.'))]) write(key, null)
    setMessage(
      failed
        ? `Erasing didn't finish, so some of your data is still on this phone. Tap Erase All Data to try again. (${(failed.reason as Error).message})`
        : 'Your data was erased. Forge starts fresh on this phone.',
    )
    setErases((n) => n + 1)
    setErasing(false)
  }

  return (
    <Page title="Settings" back={{ to: '/', label: 'Home' }}>
      <Group>
        <Row to="/setup" icon="target" detail={profile.data ? `${formatKcal(profile.data.calorieGoal)} kcal` : 'Not set'}>
          Goals
        </Row>
      </Group>

      <Fragment key={erases}>
        <UnitSetting />

        <EquipmentSettings />

        {healthSupported() && <HealthSettings />}

        <ClaudeKeySettings />

        <ExportSettings />
      </Fragment>

      {message && <Notice>{message}</Notice>}

      <Group title="Your data" footer="Everything you log stays on this phone and in its iCloud backup. Erasing it can't be undone.">
        <div className="p-4">
          <button onClick={eraseEverything} disabled={erasing} className={dangerButton}>
            {erasing ? 'Erasing…' : 'Erase All Data'}
          </button>
        </div>
      </Group>

      <Group title="Legal">
        <Row to="/privacy">Privacy Policy</Row>
        <Row to="/terms">Terms of Use</Row>
        <Row to="/support">Help &amp; Support</Row>
      </Group>

      <Group title="About">
        <Row detail={__APP_VERSION__}>Version</Row>
      </Group>
    </Page>
  )
}

/** Settings → Units: pounds or kilograms for lifting and body weights. Saved as you change it. */
function UnitSetting() {
  const [unit, setUnit] = useState(loadUnit)
  const change = (next: Unit) => {
    setUnit(next)
    saveUnit(next)
  }
  return (
    <Group title="Units">
      <div className="p-4">
        <Segmented
          label="Weight unit"
          options={[
            { value: 'lb', label: 'Pounds (lb)' },
            { value: 'kg', label: 'Kilograms (kg)' },
          ]}
          value={unit}
          onChange={change}
        />
      </div>
    </Group>
  )
}
