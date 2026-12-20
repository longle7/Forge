import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { read, write } from './cache'
import { primaryButton } from './components'
import { EFFECTIVE_DATE, LEGAL_PAGES } from './legal'

// Which version of the terms this device agreed to. A new EFFECTIVE_DATE (legal.ts) asks again.
const ACCEPTED_KEY = 'forge.termsAccepted'

const accepted = () => read(ACCEPTED_KEY) === EFFECTIVE_DATE // storage blocked: asked each visit, never assumed

/**
 * First launch (and whenever the terms change): what Forge is, that its numbers are estimates and not medical advice,
 * and an explicit "Agree and Continue" to the Terms of Use and Privacy Policy. An agreement people actively accept
 * holds up far better than terms that are only linked somewhere.
 *
 * Agreeing leaves you where you are: on first launch that's Home, where the Welcome card offers to set your goals.
 *
 * A native modal <dialog>: it traps focus and hides the app behind it from screen readers. Escape doesn't dismiss it
 * (agreeing is the way in). It steps aside on the legal pages themselves, so people can read them first.
 */
export default function Welcome() {
  const { pathname } = useLocation()
  const [agreed, setAgreed] = useState(accepted)
  const dialog = useRef<HTMLDialogElement>(null)
  const open = !agreed && !LEGAL_PAGES.includes(pathname)

  useEffect(() => {
    const d = dialog.current
    if (open && d && !d.open) {
      d.showModal()
      d.querySelector('button')?.focus() // showModal focuses the first link; the action is the button
    }
    if (!open && d?.open) d.close()
  }, [open])

  const agree = () => {
    write(ACCEPTED_KEY, EFFECTIVE_DATE) // if it can't be stored, it still counts for this visit
    setAgreed(true)
  }

  if (agreed) return null
  return (
    <dialog
      ref={dialog}
      aria-labelledby="welcome-title"
      onCancel={(event) => event.preventDefault()} // Escape: stay until they agree
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-3xl bg-canvas p-6 text-ink shadow-xl backdrop:bg-black/50"
    >
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="size-12 rounded-2xl" />
          <h2 id="welcome-title" className="text-[22px] font-bold">
            Welcome to Forge
          </h2>
        </div>
        <p>
          Workouts, food, and habits. Everything you log stays on this phone.
        </p>
        <p className="rounded-2xl bg-amber/15 p-3 text-[15px]">
          Forge's calorie and nutrition numbers are estimates, not medical advice. Check with a doctor before big changes to
          how you eat or exercise.
        </p>
        <p className="text-[15px] text-muted">
          By continuing, you agree to the{' '}
          <Link to="/terms" className="text-coral-ink underline">
            Terms of Use
          </Link>{' '}
          and{' '}
          <Link to="/privacy" className="text-coral-ink underline">
            Privacy Policy
          </Link>
          .
        </p>
        <button onClick={agree} className={primaryButton}>
          Agree and Continue
        </button>
      </div>
    </dialog>
  )
}
