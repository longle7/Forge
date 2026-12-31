import { Component, useEffect, useRef, type MouseEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { ApiError, type Exercise, type Workout } from './api'
import { workoutStart } from './dates'
import { foodIcon } from './foodIcon'
import { Icon, type IconName } from './icons'
import { musclesWorked, workoutMuscles } from './lifts'
import { WorkoutMuscles } from './MuscleFigure'
import { haptic } from './notify'
import { formatKcal } from './nutrition'
import type { DayStatus } from './progress'
import { useTitle } from './usePolling'
import { formatDay, formatDuration, workoutLength } from './workouts'

// Buttons: one look per job, every one at least 44 px tall (Apple's minimum tap size).

/** The main action: the Sunrise gradient, deep enough for white text to pass WCAG AA. */
export const primaryButton =
  'flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-linear-to-r from-coral-deep to-pink-deep px-4 font-semibold text-white transition active:opacity-80 disabled:opacity-40'
/** A secondary action: coral text on a soft coral tint. */
export const tintedButton =
  'flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-coral/12 px-4 text-[15px] font-semibold text-coral-ink transition active:opacity-70 disabled:opacity-40'
/** A text action in the tint color ("Edit", "+ Add set"). */
export const plainButton = 'inline-flex min-h-11 items-center gap-1 px-1 text-coral-ink active:opacity-60 disabled:opacity-40'
/** A destructive action ("Delete workout"). */
export const dangerButton =
  'flex min-h-12 w-full items-center justify-center rounded-2xl bg-surface text-red-600 active:opacity-60 disabled:opacity-40 dark:text-red-400'
/**
 * Text and number fields. 16 px or larger text stops iOS Safari from zooming in on focus. Placeholders are the full muted
 * color (4.5:1 on the fill), since in the logger they're last time's numbers, worth reading.
 */
export const field =
  'min-h-11 w-full rounded-xl bg-fill px-3 text-[17px] text-ink outline-none placeholder:text-muted focus:ring-2 focus:ring-coral'
/** For a 36 px chip or button: its tap area reaches 4 px past each edge, to 44 px, while it looks the same. */
export const tapArea = 'relative before:absolute before:-inset-1'

/**
 * Every screen: an iOS large title, with a back button above it on deeper screens. `eyebrow` is the small line over
 * the title (Home's date); `action` sits at the title's right (Home's Settings button).
 */
export function Page({ title, eyebrow, back, action, children }: {
  title: string
  eyebrow?: string
  back?: { to: string; label: string }
  action?: ReactNode
  children: ReactNode
}) {
  useTitle(title || undefined)
  return (
    <>
      {back && <NavBar back={back} />}
      <header className={`flex items-end justify-between gap-3 ${back ? '' : 'pt-4'}`}>
        <div className="min-w-0">
          {eyebrow && <p className="text-[13px] font-semibold tracking-wide text-muted uppercase">{eyebrow}</p>}
          <h1 className="text-[34px] leading-tight font-bold tracking-tight">{title}</h1>
        </div>
        {action}
      </header>
      {children}
    </>
  )
}

/**
 * The bar above a deeper screen's title: Back, labeled with where it goes, like iOS. It sticks just under the iPhone's
 * status bar, which App blurs.
 */
function NavBar({ back }: { back: { to: string; label: string } }) {
  const location = useLocation()
  const navigate = useNavigate()
  return (
    <div className="sticky top-[env(safe-area-inset-top)] z-10 -mx-4 bg-canvas/85 px-2 backdrop-blur-md">
      <button
        // Opened from a link or bookmark there's no history to go back to, so go to the parent screen.
        onClick={() => (location.key === 'default' ? navigate(back.to) : navigate(-1))}
        className="flex min-h-11 items-center text-coral-ink active:opacity-60"
      >
        <Icon name="chevronLeft" className="size-7" />
        {back.label}
      </button>
    </div>
  )
}

/** A white card on the cream canvas. With `to`, the whole card is a link; with `onClick`, a button. */
export function Card({ children, to, onClick, className = '' }: { children: ReactNode; to?: string; onClick?: () => void; className?: string }) {
  const style = `block rounded-2xl bg-surface p-4 shadow-[0_1px_2px_rgb(42_31_26/0.06)] ${className}`
  const pressable = `${style} transition active:scale-[0.99]`
  if (to) {
    return (
      <Link to={to} className={pressable}>
        {children}
      </Link>
    )
  }
  if (onClick) {
    return (
      <button onClick={onClick} className={`${pressable} w-full text-left`}>
        {children}
      </button>
    )
  }
  return <div className={style}>{children}</div>
}

/** Exercises done back to back as a superset: their cards as one group, joined by a coral edge under a "Superset" label. */
export function SupersetGroup({ children }: { children: ReactNode }) {
  return (
    <section className="space-y-2 border-l-4 border-coral pl-2">
      <h2 className="px-1 text-[13px] font-semibold tracking-wide text-coral-ink uppercase">Superset</h2>
      {children}
    </section>
  )
}

/** A bold section title between cards ("This Week"), with an optional link at its right ("See All"). */
export function SectionTitle({ title, link }: { title: string; link?: { to: string; label: string } }) {
  return (
    <div className="flex items-end justify-between px-1 pt-2">
      <h2 className="text-[22px] font-bold tracking-tight">{title}</h2>
      {link && (
        // Padding grows the tap area to 44 px; the negative margin keeps the text where it was.
        <Link to={link.to} className="-m-2.5 p-2.5 text-coral-ink active:opacity-60">
          {link.label}
        </Link>
      )}
    </div>
  )
}

/** An inset grouped list, like iOS Settings: an optional small title, rows, and a footnote. */
export function Group({ title, footer, children }: { title?: string; footer?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      {title && <h2 className="px-4 text-[13px] text-muted uppercase">{title}</h2>}
      <div className="divide-y divide-line overflow-hidden rounded-2xl bg-surface">{children}</div>
      {footer && <p className="px-4 text-[13px] text-muted">{footer}</p>}
    </section>
  )
}

/** One row of a Group. With `to` it's a link with a chevron; `detail` is the gray text at its right. */
export function Row({ children, detail, to, icon }: { children: ReactNode; detail?: ReactNode; to?: string; icon?: IconName }) {
  const content = (
    <>
      {icon && (
        <span className="grid size-8 place-items-center rounded-lg bg-coral/12 text-coral-ink">
          <Icon name={icon} className="size-5" />
        </span>
      )}
      <span className="min-w-0 flex-1">{children}</span>
      {detail !== undefined && <span className="shrink-0 text-muted">{detail}</span>}
      {to && <Icon name="chevronRight" className="size-5 text-muted/60" />}
    </>
  )
  const style = 'flex min-h-11 items-center gap-3 px-4 py-2.5'
  return to ? (
    <Link to={to} className={`${style} active:bg-fill`}>
      {content}
    </Link>
  ) : (
    <div className={style}>{content}</div>
  )
}

/** Apple-style activity rings, outermost first. Each value runs 0 to 1; more than 1 stays a full ring. */
export function Rings({ rings, size = 128 }: { rings: { label: string; value: number; color: string }[]; size?: number }) {
  const stroke = 12
  const gap = 3
  const center = size / 2
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      style={{ width: size, height: size }}
      className="shrink-0"
      role="img"
      aria-label={rings.map((r) => `${r.label} ${Math.round(Math.min(1, r.value) * 100)}%`).join(', ')}
    >
      {rings.map((ring, i) => {
        const r = center - stroke / 2 - i * (stroke + gap)
        const circumference = 2 * Math.PI * r
        const progress = Math.max(0, Math.min(1, ring.value))
        return (
          <g key={ring.label} transform={`rotate(-90 ${center} ${center})`}>
            <circle cx={center} cy={center} r={r} fill="none" style={{ stroke: ring.color }} strokeOpacity={0.18} strokeWidth={stroke} />
            {progress > 0 && (
              <circle
                cx={center}
                cy={center}
                r={r}
                fill="none"
                style={{ stroke: ring.color }}
                strokeWidth={stroke}
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={circumference * (1 - progress)}
                className="transition-[stroke-dashoffset] duration-700 ease-out"
              />
            )}
          </g>
        )
      })}
    </svg>
  )
}

/** A macro's progress toward its goal: "Protein 96 / 167 g" over a bar. */
export function MacroBar({ label, value, goal, color, unit = 'g', limit = false }: {
  label: string
  value: number
  goal: number
  color: string
  unit?: string
  limit?: boolean // the goal is a most, not a target: over it shows amber
}) {
  const progress = goal > 0 ? Math.min(1, value / goal) : 0
  const over = limit && value > goal
  return (
    <div>
      <div className="flex justify-between text-[13px]">
        <span className="font-semibold">{label}</span>
        <span className="text-muted tabular-nums">
          {Math.round(value).toLocaleString()} / {goal.toLocaleString()} {unit}
          {over && ' · over'}
        </span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-fill">
        <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${progress * 100}%`, background: over ? 'var(--color-amber)' : color }} />
      </div>
    </div>
  )
}

/** A row of a bar list: the label, a bar filled to `share` (0 to 1), and the value ("Z2 Easy", the bar, "12m"). */
export function BarRow({ label, share, color, value }: { label: ReactNode; share: number; color: string; value: string }) {
  return (
    <li className="flex items-center gap-3">
      <span className="w-28 shrink-0">{label}</span>
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-fill">
        <div className="h-full rounded-full" style={{ width: `${share * 100}%`, background: color }} />
      </div>
      <span className="w-14 shrink-0 text-right text-muted tabular-nums">{value}</span>
    </li>
  )
}

/** − value + buttons, like iOS's stepper. `text` shows in place of the value ("8, 8, 6": sets with different reps). */
export function Stepper({ value, text, onChange, min, max, label }: {
  value: number
  text?: string
  onChange: (value: number) => void
  min: number
  max: number
  label: string
}) {
  const button = `${tapArea} grid size-9 place-items-center rounded-lg bg-fill text-[20px] leading-none text-coral-ink active:opacity-60 disabled:opacity-30`
  return (
    <div role="group" aria-label={label} className="flex items-center gap-1">
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} aria-label={`Less ${label}`} className={button}>
        −
      </button>
      <span className="min-w-8 text-center font-semibold tabular-nums" aria-live="polite">
        {text ?? value}
      </span>
      <button type="button" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label={`More ${label}`} className={button}>
        +
      </button>
    </div>
  )
}

/** iOS's on/off switch. It's 32 px tall, so its tap area reaches 6 px past each edge, to 44 px (tapArea is for 36 px). */
export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (checked: boolean) => void; label: string; disabled?: boolean }) {
  const toggle = () => {
    void haptic('tap')
    onChange(!checked)
  }
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={toggle}
      className={`relative h-8 w-13 shrink-0 rounded-full transition before:absolute before:-inset-1.5 disabled:opacity-50 ${checked ? 'bg-green-strong' : 'bg-muted/30'}`}
    >
      <span className={`absolute top-1 left-1 size-6 rounded-full bg-white shadow transition ${checked ? 'translate-x-5' : ''}`} />
    </button>
  )
}

/** iOS's segmented control: a few options, one chosen. In dark mode the chosen one is lighter than its track, as on iOS. */
export function Segmented<T extends string | number>({ options, value, onChange, label }: {
  options: { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
  label: string
}) {
  const choose = (next: T) => {
    if (next !== value) void haptic('tap')
    onChange(next)
  }
  return (
    <div role="radiogroup" aria-label={label} className="grid auto-cols-fr grid-flow-col gap-1 rounded-xl bg-fill p-1">
      {options.map((option) => {
        const selected = option.value === value
        return (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => choose(option.value)}
            className={`${tapArea} min-h-9 rounded-lg px-1 text-[14px] font-semibold whitespace-nowrap transition ${selected ?'bg-surface text-ink shadow-[0_1px_3px_rgb(42_31_26/0.12)] dark:bg-[#4a3830]' : 'text-muted'}`}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

// The button or link tapped last, for Sheet to give focus back to: Safari doesn't focus one that's tapped.
let tapped: HTMLElement | null = null
document.addEventListener('click', (event) => (tapped = (event.target as Element).closest<HTMLElement>('button, a')), true)

/**
 * A bottom sheet: a native modal <dialog> that slides up from the bottom, with Cancel at its top left and `action`
 * (Save, Add) at its top right, in bold like iOS's Done and above the keyboard. It traps focus; Escape, Cancel, or a
 * tap on the dimmed backdrop calls `onClose`, and the owner removes it from the page when it's done. Focus then goes
 * back to the button that opened it, so VoiceOver goes on from there. `full` fills the screen.
 */
export function Sheet({ title, full, action, onClose, children }: {
  title: string
  full?: boolean
  action?: ReactNode
  onClose: () => void
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    // The button just tapped, as a rule. When one sheet follows another (a scan's steps), that button went with the sheet
    // before, which has just given focus back to its own opener, so this one will too. Never a field: focus there would
    // bring up the keyboard.
    const opener = tapped?.isConnected ? tapped : document.activeElement?.closest<HTMLElement>('button, a')
    if (!dialog.current?.open) dialog.current?.showModal() // StrictMode runs this twice in development
    return () => opener?.focus({ preventScroll: true, focusVisible: false }) // does nothing if it's off the page by now
  }, [])
  // A tap on the backdrop lands on the <dialog> itself, outside the panel. A full sheet has no backdrop, and a tap on
  // the <dialog> there is on its empty space, which mustn't close it.
  const closeOnBackdrop = (event: MouseEvent<HTMLDialogElement>) => {
    if (!full && event.target === event.currentTarget) dialog.current?.close()
  }
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={closeOnBackdrop}
      aria-label={title}
      className={`${full ? 'm-0 h-full max-h-none max-w-none' : 'mx-auto mt-auto mb-0 max-h-[92dvh] max-w-xl rounded-t-3xl border-t border-line'} sheet-enter w-full bg-canvas p-0 text-ink backdrop:bg-black/40 dark:backdrop:bg-black/65`}
    >
      <div className={`mx-auto max-w-xl space-y-4 px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] ${full ? 'pt-[calc(0.5rem+env(safe-area-inset-top))]' : 'pt-2'}`}>
        {!full && <div className="mx-auto h-1.5 w-10 rounded-full bg-line" aria-hidden />}
        {/* Three columns, so the title stays centered whatever the buttons beside it say. */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <button type="button" onClick={() => dialog.current?.close()} className={`justify-self-start ${plainButton}`}>
            Cancel
          </button>
          <h2 className="font-semibold">{title}</h2>
          <div className="justify-self-end font-semibold">{action}</div>
        </div>
        {children}
      </div>
    </dialog>
  )
}

/** "PR": a set that beat every earlier workout. */
export function PrBadge() {
  return (
    <span className="rounded-full bg-amber/20 px-2 py-0.5 text-xs font-bold text-amber-ink">
      PR<span className="sr-only"> (personal record)</span>
    </span>
  )
}

/** A badge's icon on an amber disc, the PR badge's colors. Decorative: the badge's title is always beside it. */
export function BadgeIcon({ icon }: { icon: IconName }) {
  return (
    <span className="grid size-11 shrink-0 place-items-center rounded-full bg-amber/20 text-amber-ink">
      <Icon name={icon} className="size-6" />
    </span>
  )
}

/** A finished workout in a list (Home, Workouts, History): the muscles it worked, its name, "day · length", and PR when it set any. */
export function WorkoutRow({ workout, exercises, prs }: { workout: Workout; exercises: Exercise[]; prs: number }) {
  const muscles = workoutMuscles(workout.sets, exercises)
  const summary = [formatDay(workoutStart(workout)), workout.source === 'health' && 'Apple Watch', formatDuration(workoutLength(workout))].filter(Boolean).join(' · ')
  return (
    <Row to={`/workouts/history/${workout.id}`} detail={prs > 0 ? <PrBadge /> : undefined}>
      <span className="flex items-center gap-3">
        <WorkoutMuscles muscles={muscles} />
        <span className="min-w-0">
          <span className="block font-medium">{workout.name}</span>
          <span className="block text-[15px] text-muted">{summary}</span>
          <span className="sr-only">{musclesWorked(muscles)}</span>
        </span>
      </span>
    </Row>
  )
}

// Errors look the same everywhere: a Status box, an error Notice.
const errorColors = 'bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-100'

/** A message under a form or action: what happened, or what to do next. `tone="error"` when something failed. */
export function Notice({ tone, children }: { tone?: 'error'; children: ReactNode }) {
  return (
    <p role={tone === 'error' ? 'alert' : 'status'} className={`rounded-2xl px-4 py-3 text-[15px] ${tone === 'error' ? errorColors : 'bg-amber/15 text-ink'}`}>
      {children}
    </p>
  )
}

/** An AI feature's error. One about your Claude API key (none saved, or rejected) links to Settings, where it's fixed. */
export function AiErrorNotice({ error }: { error: string }) {
  return (
    <Notice tone="error">
      {error}
      {error.includes('Claude API key') && (
        <>
          {' '}
          <Link to="/settings" className="font-semibold underline">
            Open Settings
          </Link>
        </>
      )}
    </Notice>
  )
}

/**
 * An error box with Try Again, or `rows` placeholder cards while loading. `onRetry` loads again (a page passes its
 * usePolling reload); without it, Try Again reloads the whole app.
 */
export function Status({ error, loading, rows = 3, onRetry = () => location.reload() }: {
  error?: Error
  loading?: boolean
  rows?: number
  onRetry?: () => void
}) {
  if (error) {
    return (
      <div className={`flex items-center justify-between gap-3 rounded-2xl p-4 text-[15px] ${errorColors}`}>
        <p role="alert">{friendlyError(error)}</p>
        <button onClick={onRetry} className="min-h-11 shrink-0 rounded-lg bg-red-900/10 px-3 font-semibold dark:bg-white/10">
          Try again
        </button>
      </div>
    )
  }
  if (loading) {
    return (
      <div className="space-y-2" role="status" aria-label="Loading">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="h-16 rounded-2xl bg-fill motion-safe:animate-pulse" />
        ))}
      </div>
    )
  }
  return null
}

function friendlyError(error: Error): string {
  const status = error instanceof ApiError ? error.status : undefined
  if (status === 0) return error.message // timed out or no connection: api.ts wrote it for people
  if (status === 429) return 'Too many requests right now. Please wait a moment and try again.'
  if (status === 404) return "We couldn't find that. It may have been deleted."
  return "Couldn't load this right now. Please try again."
}

/** Search box. The keyboard's Search key (Enter) calls `onSubmit`, e.g. to pick the top result. */
export function SearchInput({ value, onChange, placeholder, onSubmit }: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  onSubmit?: () => void
}) {
  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit?.()
      }}
      className="flex items-center gap-2 rounded-xl bg-fill px-3 focus-within:ring-2 focus-within:ring-coral"
    >
      <Icon name="search" className="size-5 text-muted" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        enterKeyHint="search"
        className="min-h-11 w-full bg-transparent text-[17px] outline-none placeholder:text-muted"
      />
    </form>
  )
}

/** Catches a crash anywhere below it and offers a way out instead of a blank screen. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false }

  static getDerivedStateFromError() {
    return { crashed: true }
  }

  // Going to another page clears it: App keys this boundary by page. Home may be what crashed, though, and going from
  // Home to Home changes nothing, so Go Home loads the app again.
  render() {
    return this.state.crashed ? (
      <NotFound title="Something went wrong" message="Forge hit an unexpected problem. Your workout in progress is still saved on this phone." reload />
    ) : (
      this.props.children
    )
  }
}

/** A missing page or workout: says so plainly and offers a way on (Home, or `back` like "All workouts"). */
export function NotFound({
  title = 'Page not found',
  message = "This page doesn't exist. It may have moved.",
  back,
  reload,
}: {
  title?: string
  message?: string
  back?: { to: string; label: string }
  reload?: boolean // the way on loads the app again
}) {
  useTitle(title)
  return (
    <div className="space-y-4 pt-12 text-center">
      <h1 className="text-[28px] font-bold">{title}</h1>
      <p className="text-muted">{message}</p>
      <Link to={back?.to ?? '/'} reloadDocument={reload} className={primaryButton}>
        {back?.label ?? 'Go Home'}
      </Link>
    </div>
  )
}

/**
 * A food in a list: its name (checked when USDA measured it), a detail line (brand, serving), and its calories. With
 * `onAdd`, a + beside it, to log it without opening it.
 */
export function FoodRow({ onAdd, ...food }: { name: string; verified?: boolean; ai?: boolean; detail: ReactNode; calories: number; onClick: () => void; onAdd?: () => void }) {
  const { name, verified, ai, detail, calories, onClick } = food
  if (onAdd) {
    return (
      <div className="flex items-center">
        <div className="min-w-0 flex-1">
          <FoodRow {...food} />
        </div>
        <button onClick={onAdd} aria-label={`Add ${name}`} className="grid size-11 shrink-0 place-items-center text-coral-ink active:bg-fill">
          <Icon name="plus" className="size-5" />
        </button>
      </div>
    )
  }
  return (
    <button onClick={onClick} className="flex min-h-11 w-full items-center gap-3 px-4 py-2.5 text-left active:bg-fill">
      <span aria-hidden className="grid size-8 shrink-0 place-items-center text-2xl">
        {foodIcon(name)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1">
          <span className="truncate">{name}</span>
          {verified && (
            <span role="img" aria-label="Verified: USDA" title="Verified: USDA" className="grid size-4 shrink-0 place-items-center rounded-full bg-green-strong text-white">
              <Icon name="check" className="size-3" />
            </span>
          )}
          {ai && (
            <span role="img" aria-label="AI estimate" title="AI estimate" className="shrink-0 rounded bg-fill px-1 text-[11px] font-semibold text-muted">
              AI
            </span>
          )}
        </span>
        <span className="block truncate text-[15px] text-muted">{detail}</span>
      </span>
      <span className="shrink-0 text-muted tabular-nums">{formatKcal(calories)} kcal</span>
    </button>
  )
}

export function CardTitle({ icon, title, detail }: { icon: Parameters<typeof Icon>[0]['name']; title: string; detail?: string }) {
  return (
    <div className="flex items-center gap-2">
      <Icon name={icon} className="size-5 text-coral-ink" />
      <h2 className="font-semibold">{title}</h2>
      {detail && <span className="ml-auto text-[13px] text-muted">{detail}</span>}
    </div>
  )
}

/** A stat: label, then the value (proportional figures, as a standalone number should be). */
export function Stat({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div>
      <p className="text-[13px] text-muted">{label}</p>
      <p className="text-[24px] leading-tight font-bold">{value}</p>
      {detail && <p className="text-[13px] text-muted">{detail}</p>}
    </div>
  )
}

/** One day of the training calendar. Never color alone: done has a check, missed is an open ring, rest a dash. */
export function DayDot({ status }: { status: DayStatus }) {
  const base = 'grid size-7 place-items-center rounded-full'
  if (status === 'done' || status === 'extra')
    return (
      <span className={`${base} ${status === 'done' ? 'bg-green-strong text-white' : 'bg-green/20 text-green-ink'}`}>
        <Icon name="check" className="size-4 stroke-[3]" />
      </span>
    )
  if (status === 'missed') return <span className={`${base} border-2 border-muted`} />
  if (status === 'planned') return <span className={`${base} border-2 border-coral-ink`} />
  if (status === 'rest') return <span className={`${base} text-muted`}>–</span>
  // Days with no workout and nothing planned (before the plan, or without one) get a faint dot.
  return <span className={`${base} text-muted/50`}>·</span>
}
