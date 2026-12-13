import { Capacitor, registerPlugin } from '@capacitor/core'
import type { TimeOutPlan } from './api'
import { localDate } from './dates'
import { CHANGED, get, update } from './store'
import { isUnlocked, todaySoFar, unlockGoals } from './timeout'

/** What the iPhone needs to know about a plan to block its apps (see plugins/screen-time). */
interface PlanLock {
  id: string
  locked: boolean // today's goals aren't all met yet
  hasGoals: boolean // locks again at midnight, when the goals start over
  dailyLimitMinutes: number | null
}

// The native side: plugins/screen-time, Apple's Screen Time (Family Controls). The apps each plan blocks never leave
// the iPhone: Apple's picker gives Forge tokens only Screen Time can read.
const ScreenTime = registerPlugin<{
  requestAccess(): Promise<void>
  chooseApps(options: { id: string }): Promise<{ count?: number }>
  sync(options: { plans: PlanLock[] }): Promise<{ counts: Record<string, number> }>
}>('ScreenTime')

/** Blocking apps needs the plugin, which is only in the iPhone app. */
export const blockingSupported = () => Capacitor.isPluginAvailable('ScreenTime')
/** What Time Out says where it can't block (the website, or an iPhone build without Screen Time). */
export const BLOCKING_LATER = 'Blocking comes to the iPhone app once Apple approves Screen Time access. The goals work now.'

/**
 * Asks for Screen Time access (Apple's sheet, the first time), then shows Apple's app picker for a plan. Resolves to
 * how many apps, categories, and websites were chosen, or undefined if it was cancelled.
 */
export async function chooseApps(id: string): Promise<number | undefined> {
  await ScreenTime.requestAccess()
  return (await ScreenTime.chooseApps({ id })).count
}

/** Each plan's lock, from what's logged today. */
function planLocks(today: string): PlanLock[] {
  const day = todaySoFar({ plan: get('plan'), workouts: get('workouts'), food: get('foodLog').filter((f) => f.date === today), weighIns: get('weighIns'), habits: get('habits') }, today)
  return get('timeoutPlans').map((plan) => {
    const goals = unlockGoals(plan.goals, day)
    return { id: plan.id, locked: !isUnlocked(goals), hasGoals: goals.length > 0, dailyLimitMinutes: plan.dailyLimitMinutes ?? null }
  })
}

/**
 * Tells the iPhone which plans' apps to block now. Every plan goes each time, so one deleted (or gone with a restore)
 * stops blocking too. Each plan's app count comes back from the iPhone, which has the real choice: a backup restored on
 * another phone has none yet.
 */
export async function syncLocks(now = new Date()): Promise<void> {
  if (!blockingSupported()) return
  const { counts } = await ScreenTime.sync({ plans: planLocks(localDate(now)) })
  const wrong = (p: TimeOutPlan) => p.id in counts && counts[p.id] !== p.appCount
  if (get('timeoutPlans').some(wrong)) await update('timeoutPlans', (list) => list.map((p) => (wrong(p) ? { ...p, appCount: counts[p.id] } : p)))
}

/**
 * Keeps the blocks in step: now, after every change to your data (logging a workout, a meal, a weigh-in, or a habit is
 * what unlocks; every way of logging saves through store.ts), and when the app comes back, which may be a new day.
 * Returns the unsubscribe.
 */
export function watchLocks(): () => void {
  if (!blockingSupported()) return () => {}
  // Once for changes made together: Erase All Data and Restore from Backup change every collection at once.
  let pending: ReturnType<typeof setTimeout> | undefined
  const sync = () => {
    clearTimeout(pending)
    pending = setTimeout(() => {
      if (!document.hidden) syncLocks().catch(() => {}) // Screen Time not allowed yet: nothing to block
    })
  }
  sync()
  window.addEventListener(CHANGED, sync)
  document.addEventListener('visibilitychange', sync)
  return () => {
    clearTimeout(pending)
    window.removeEventListener(CHANGED, sync)
    document.removeEventListener('visibilitychange', sync)
  }
}
