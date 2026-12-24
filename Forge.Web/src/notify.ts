import { Capacitor } from '@capacitor/core'
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics'
import { LocalNotifications } from '@capacitor/local-notifications'
import type { Habit } from './api'
import { FIRST_REMINDER_ID, habitReminders, loadReminders } from './habits'

const REST_ID = 1
// An iPhone shows a notification without a sound unless it's given one. A name that isn't a sound file in the app plays
// the phone's usual sound; an empty one stays silent.
const sound = 'default'
let resting = Promise.resolve()

/**
 * In the iPhone app: a notification when the rest timer ends (`at`, ms since epoch), so it reaches you even with the
 * phone locked; undefined cancels it. The first one asks for permission. On the website it does nothing: the page
 * chimes instead, while it's open.
 */
export function notifyRestEnd(at: number | undefined): Promise<void> {
  if (!Capacitor.isNativePlatform()) return Promise.resolve()
  // One at a time, like remindHabits: a rest cancelled right after it started (the workout closed) could otherwise
  // finish its cancel first, and the start schedule "Rest is up" after the workout's over.
  resting = resting.then(async () => {
    try {
      await LocalNotifications.cancel({ notifications: [{ id: REST_ID }] })
      if (!at || at <= Date.now()) return
      if ((await LocalNotifications.requestPermissions()).display !== 'granted') return
      await LocalNotifications.schedule({ notifications: [{ id: REST_ID, title: 'Rest is up', body: 'Time for your next set.', sound, schedule: { at: new Date(at) } }] })
    } catch {
      // no notification: the timer on screen still counts down
    }
  })
  return resting
}

// One reschedule at a time: two at once (quick taps on Water) could interleave, leaving the older one's reminders up.
let reminding = Promise.resolve()

/**
 * In the iPhone app: replaces the scheduled habit reminders with ones for `habits` as they are now, so a reminder you
 * cleared, a habit deleted or archived, or one already done today no longer goes off. The first reminder set asks for
 * permission. On the website it does nothing.
 */
export function remindHabits(habits: Habit[]) {
  if (!Capacitor.isNativePlatform()) return
  reminding = reminding.then(async () => {
    try {
      const { notifications } = await LocalNotifications.getPending()
      const old = notifications.filter((n) => n.id >= FIRST_REMINDER_ID)
      if (old.length) await LocalNotifications.cancel({ notifications: old.map(({ id }) => ({ id })) })
      const reminders = habitReminders(habits, loadReminders(), new Date())
      if (!reminders.length || (await LocalNotifications.requestPermissions()).display !== 'granted') return
      await LocalNotifications.schedule({ notifications: reminders.map(({ at, ...n }) => ({ ...n, sound, schedule: { at } })) })
    } catch {
      // no reminders: the habits on Time Out still show what's left today
    }
  })
}

/**
 * In the iPhone app: a touch you can feel. `tap` for a light one (a set checked off, a switch), `success` when
 * something is done (a save, a PR), `warning` when it needs you (rest is up). On the website it does nothing.
 */
export async function haptic(kind: 'tap' | 'success' | 'warning') {
  if (!Capacitor.isNativePlatform()) return
  try {
    if (kind === 'tap') await Haptics.impact({ style: ImpactStyle.Light })
    else await Haptics.notification({ type: kind === 'success' ? NotificationType.Success : NotificationType.Warning })
  } catch {
    // no haptics on this phone: nothing depends on them
  }
}
