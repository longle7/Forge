import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { getRecentFoods, isNative, MEALS, randomId, saveFoodEntry, type Meal } from './api'
import { base64, describeMeal, scanLabel, scanMeal, type ScannedFood } from './claude'
import { getKey, useHasClaudeKey } from './claudeKey'
import { AiErrorNotice, field, Notice, plainButton, primaryButton, Sheet, tintedButton } from './components'
import { Icon, type IconName } from './icons'
import { haptic } from './notify'
import { formatKcal, MICROS, optionalNumber } from './nutrition'
import { parseLabel, rows } from './labelParse'
import { parseMeal } from './mealParse'
import { BarcodeScanner, giveScanConsent, hasScanConsent, shrinkPhoto } from './photo'
import { decimalText } from './units'
import { useAction } from './usePolling'

type Kind = 'label' | 'meal' | 'voice'
const TITLES: Record<Kind, string> = { label: 'Scan a Label', meal: 'Snap a Meal', voice: 'Say a Meal' }
const ICONS: Record<Kind, IconName> = { label: 'camera', meal: 'sparkles', voice: 'mic' }
const READING: Record<Kind, string> = { label: 'Reading the label…', meal: 'Looking at your plate…', voice: 'Working out what you ate…' }
// A scanned food while you check it: every number is text, so a field can be cleared and retyped. `id` is its entry's, so
// a save that fails and is tried again is the same entry, not a second.
type Item = { id: string; name: string; brand?: string | null; serving: string; servings: string; calories: string; protein: string; carbs: string; fat: string; fiber: string; sugar: string; sodium: string }

const toItem = (food: ScannedFood): Item => ({
  id: randomId(),
  name: food.name,
  brand: food.brand,
  serving: food.serving,
  servings: String(food.servings ?? 1),
  calories: String(food.calories),
  protein: String(food.protein),
  carbs: String(food.carbs),
  fat: String(food.fat),
  fiber: food.fiber == null ? '' : String(food.fiber),
  sugar: food.sugar == null ? '' : String(food.sugar),
  sodium: food.sodium == null ? '' : String(food.sodium),
})

/**
 * Photo and voice logging on Add Food: Scan a Label, Snap a Meal, or Say a Meal. A photo (shrunk on the phone) or what
 * you said is read by Claude (the first time, after you agree to that), and comes back for you to check and edit before
 * anything is logged. Snap a Meal and Say a Meal show only once your Claude key is saved; Scan a Label always shows, and
 * without a key explains how to add one.
 */
export function ScanFlow({ date, meal, onLogged }: { date: string; meal: Meal; onLogged: () => void }) {
  // `input`: the photo, or for Say a Meal the words.
  const [step, setStep] = useState<{ kind: Kind; at: 'speaking' | 'consent' | 'reading' | 'review'; input?: File | string; items?: Item[] }>()
  const [error, setError] = useState<string>()
  const hasKey = useHasClaudeKey()
  const scans = useRef(0) // goes up with each scan and with Cancel, so an answer that comes after either is dropped

  const read = async (kind: Kind, input: File | string) => {
    const scan = ++scans.current
    setError(undefined)
    setStep({ kind, at: 'reading' })
    try {
      const foods =
        typeof input === 'string' ? await readMeal(input)
        : kind === 'label' ? [await readLabel(input)]
        : await scanMeal(await shrinkPhoto(input))
      if (scan !== scans.current) return
      setStep({ kind, at: 'review', items: foods.map(toItem) })
    } catch (e) {
      if (scan !== scans.current) return
      // Say a Meal goes back to what you said, so it can be fixed and tried again.
      setStep(typeof input === 'string' ? { kind, at: 'speaking', input } : undefined)
      setError((e as Error).message)
    }
  }
  const readOrAsk = (kind: Kind, input: File | string) => (hasScanConsent() ? void read(kind, input) : setStep({ kind, at: 'consent', input }))

  const choose = (kind: Kind) => (event: ChangeEvent<HTMLInputElement>) => {
    const photo = event.target.files?.[0]
    event.target.value = '' // so the same photo can be chosen again
    if (photo) readOrAsk(kind, photo)
  }
  const close = () => {
    scans.current++
    setStep(undefined)
    setError(undefined)
  }

  return (
    <>
      <div className={`grid gap-3 ${hasKey ? 'grid-cols-2' : ''}`}>
        <ScanTile icon="camera" title="Scan a Label" detail="Reads the Nutrition Facts" onChange={choose('label')} />
        {hasKey && <ScanTile icon="sparkles" title="Snap a Meal" detail="Estimates each food" onChange={choose('meal')} />}
      </div>
      {hasKey && (
        <button onClick={() => setStep({ kind: 'voice', at: 'speaking', input: '' })} className={`flex w-full items-center gap-3 text-left ${tile}`}>
          <TileIcon icon="mic" />
          <span>
            <span className="block font-semibold">Say a Meal</span>
            <span className="block text-[13px] text-muted">Tell Forge what you ate</span>
          </span>
        </button>
      )}
      {error && step?.at !== 'speaking' && <AiErrorNotice error={error} />}

      {step?.at === 'speaking' && <SayMeal initial={step.input as string} error={error} onDone={(text) => readOrAsk('voice', text)} onClose={close} />}

      {step?.at === 'consent' && (
        <Sheet title={step.kind === 'voice' ? 'Voice Logging' : 'Photo Logging'} onClose={close}>
          <p>
            {step.kind === 'voice'
              ? "To work out what you ate, Forge sends what you said, as text, to Anthropic's Claude. It isn't stored: only the foods you choose to log are saved."
              : "To read a label or recognize your food, Forge sends the photo to Anthropic's Claude. The photo isn't stored: only the foods you choose to log are saved."}
          </p>
          <button
            onClick={() => {
              giveScanConsent()
              void read(step.kind, step.input!)
            }}
            className={primaryButton}
          >
            Continue
          </button>
        </Sheet>
      )}

      {step?.at === 'reading' && (
        <Sheet title={TITLES[step.kind]} onClose={close}>
          <div role="status" className="flex flex-col items-center gap-3 py-8 text-center">
            <span className="grid size-14 place-items-center rounded-full bg-coral/12 text-coral-ink motion-safe:animate-pulse">
              <Icon name={ICONS[step.kind]} className="size-7" />
            </span>
            <p className="text-muted">{READING[step.kind]}</p>
          </div>
        </Sheet>
      )}

      {step?.at === 'review' && step.items && (
        <Review kind={step.kind} initial={step.items} date={date} meal={meal} onLogged={onLogged} onClose={() => setStep(undefined)} />
      )}
    </>
  )
}

/**
 * Scan a Label reads the label on the phone first: free, and quicker. Claude reads the photo only when the phone can't
 * vouch for what it read; without a Claude key, what the phone read is still there to fix by hand.
 */
async function readLabel(photo: File): Promise<ScannedFood> {
  // Small print needs more pixels than Claude does, so the phone reads a bigger copy.
  const onPhone = isNative
    ? await BarcodeScanner.readText({ image: await base64(await shrinkPhoto(photo, 2048)) }).then(({ boxes }) => parseLabel(rows(boxes)), () => undefined)
    : undefined
  if (onPhone?.confident) return onPhone.food
  if (onPhone && !(await getKey())) return onPhone.food
  return scanLabel(await shrinkPhoto(photo))
}

/**
 * Say a Meal works out simple meals ("2 eggs and a slice of toast") on the phone first, from your recent foods and the
 * everyday foods: free, and instant. Claude reads it only when the phone can't vouch for every food; without a Claude
 * key, what the phone matched is still there to fix by hand.
 */
async function readMeal(text: string): Promise<ScannedFood[]> {
  const onPhone = parseMeal(text, await getRecentFoods())
  if (onPhone.confident) return onPhone.foods
  if (onPhone.foods.length && !(await getKey())) return onPhone.foods
  return describeMeal(text)
}

const tile = 'rounded-2xl bg-surface p-4 shadow-[0_1px_2px_rgb(42_31_26/0.06)] focus-within:ring-2 focus-within:ring-coral active:scale-[0.99]'

const TileIcon = ({ icon }: { icon: IconName }) => (
  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-linear-to-br from-coral to-pink text-white">
    <Icon name={icon} className="size-6" />
  </span>
)

function ScanTile({ icon, title, detail, onChange }: { icon: IconName; title: string; detail: string; onChange: (e: ChangeEvent<HTMLInputElement>) => void }) {
  return (
    <label className={`block cursor-pointer ${tile}`}>
      <TileIcon icon={icon} />
      <span className="mt-2 block font-semibold">{title}</span>
      <span className="block text-[13px] text-muted">{detail}</span>
      {/* No `capture`, so the iPhone offers Take Photo or the Photo Library. */}
      <input type="file" accept="image/*" onChange={onChange} className="sr-only" aria-label={`${title}: take or choose a photo`} />
    </label>
  )
}

// The browser's own speech-to-text, where it has one (Safari, Chrome). Without it, the keyboard's mic does the same.
interface Recognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  start(): void
  stop(): void
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
}
const SpeechRecognition =
  typeof window === 'undefined' ? undefined
  : ((window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }).SpeechRecognition ??
    (window as unknown as { webkitSpeechRecognition?: new () => Recognition }).webkitSpeechRecognition)

/** Listens until stopped, calling `onHeard` with everything heard so far (after `before`, what was already typed). */
function useDictation(onHeard: (text: string) => void) {
  const [listening, setListening] = useState(false)
  const [failed, setFailed] = useState<string>()
  const recognition = useRef<Recognition>(undefined)
  useEffect(() => () => recognition.current?.stop(), []) // the sheet closed mid-sentence

  const toggle = (before: string) => {
    if (recognition.current) return recognition.current.stop()
    const r = new SpeechRecognition!()
    r.lang = navigator.language
    r.continuous = true
    r.interimResults = true // the words appear as you speak
    r.onresult = (event) => onHeard(`${before} ${Array.from(event.results, (result) => result[0].transcript).join(' ')}`.replace(/\s+/g, ' ').trim())
    r.onerror = (event) =>
      setFailed(event.error === 'not-allowed' || event.error === 'service-not-allowed' ? "Forge can't use the microphone. Allow it in Settings, or use the keyboard's mic." : "Didn't catch that. Try again, or type it.")
    r.onend = () => {
      recognition.current = undefined
      setListening(false)
    }
    recognition.current = r
    setFailed(undefined)
    setListening(true)
    r.start()
  }
  return { supported: SpeechRecognition !== undefined, listening, failed, toggle }
}

/** Say (or type) what you ate, then Work Out Calories. */
function SayMeal({ initial, error, onDone, onClose }: { initial: string; error?: string; onDone: (text: string) => void; onClose: () => void }) {
  const [text, setText] = useState(initial)
  const dictation = useDictation(setText)
  const problem = dictation.failed ?? error
  const done = () => {
    if (dictation.listening) dictation.toggle(text)
    onDone(text.trim())
  }
  return (
    <Sheet title="Say a Meal" onClose={onClose}>
      <p className="text-[15px] text-muted">Say what you ate, with amounts if you know them. You can fix the words before Forge works it out.</p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={4}
        maxLength={1000}
        autoFocus={!dictation.supported} // no mic button: bring up the keyboard and its mic
        placeholder="Two scrambled eggs, a slice of toast with butter, and a coffee with milk"
        aria-label="What you ate"
        className={`${field} resize-none py-2.5`}
      />
      {dictation.supported ? (
        <button onClick={() => dictation.toggle(text)} aria-pressed={dictation.listening} className={`w-full ${tintedButton}`}>
          <Icon name="mic" className={`size-5 ${dictation.listening ? 'motion-safe:animate-pulse' : ''}`} />
          {dictation.listening ? 'Listening… Tap to Stop' : 'Tap to Speak'}
        </button>
      ) : (
        <p className="text-[13px] text-muted">Tap the mic on your keyboard to speak.</p>
      )}
      {problem && <AiErrorNotice error={problem} />}
      <button onClick={done} disabled={!text.trim()} className={primaryButton}>
        <Icon name="sparkles" className="size-5" />
        Work Out Calories
      </button>
    </Sheet>
  )
}

/** Check and fix what was read, then log it: each food becomes its own entry in the chosen meal. */
function Review({ kind, initial, date, meal, onLogged, onClose }: { kind: Kind; initial: Item[]; date: string; meal: Meal; onLogged: () => void; onClose: () => void }) {
  const [items, setItems] = useState(initial)
  const { busy: saving, error, setError, run } = useAction()
  const change = (i: number, update: Partial<Item>) => setItems(items.map((item, j) => (j === i ? { ...item, ...update } : item)))
  // A number typed with the keypad's decimal comma ("1,5") is kept with a point, so it reads as 1.5.
  const changeNumber = (i: number, key: keyof Item, text: string) => change(i, { [key]: decimalText(text) })
  const number = (text: string) => Number(text) || 0
  const total = items.reduce((sum, item) => sum + number(item.calories) * number(item.servings), 0)

  const add = async () => {
    if (items.some((item) => !(number(item.servings) > 0))) return setError('Each food needs a number of servings.')
    await run(async () => {
      for (const item of items) {
        await saveFoodEntry(item.id, {
          date,
          meal,
          name: item.name.trim() || (kind === 'label' ? 'Scanned food' : 'Food'),
          brand: item.brand ?? undefined,
          serving: item.serving.trim() || '1 serving',
          servings: number(item.servings),
          calories: number(item.calories),
          protein: number(item.protein),
          carbs: number(item.carbs),
          fat: number(item.fat),
          fiber: optionalNumber(item.fiber),
          sugar: optionalNumber(item.sugar),
          sodium: optionalNumber(item.sodium),
          source: kind === 'meal' ? 'photo' : kind,
        })
      }
      void haptic('success')
      onLogged()
    })
  }

  const mealLabel = MEALS.find((m) => m.id === meal)!.label
  return (
    <Sheet title="Check and Log" onClose={onClose}>
      <p className="text-[15px] text-muted">
        {kind === 'label' ? 'Here’s what the label says. Fix anything that’s off.' : kind === 'voice' ? 'These are estimates from what you said. Adjust portions or numbers as needed.' : 'These are estimates. Adjust portions or numbers as needed.'}
      </p>
      <div className="max-h-[50dvh] space-y-3 overflow-y-auto">
        {items.map((item, i) => (
          <div key={i} className="space-y-2 rounded-2xl bg-surface p-3">
            <div className="flex items-center gap-2">
              {/* Renamed, it's another food, so not that brand's. */}
              <input value={item.name} onChange={(e) => change(i, { name: e.target.value, brand: undefined })} placeholder="Name this food" aria-label="Food name" className={`${field} font-semibold`} />
              {items.length > 1 && (
                <button onClick={() => setItems(items.filter((_, j) => j !== i))} aria-label={`Remove ${item.name || 'this food'}`} className="grid size-11 shrink-0 place-items-center rounded-xl text-muted active:bg-fill">
                  <Icon name="trash" className="size-5" />
                </button>
              )}
            </div>
            {item.brand && <p className="text-[13px] text-muted">{item.brand}</p>}
            <div className="grid grid-cols-[1fr_6rem] items-end gap-2">
              <label className="block">
                <span className="text-[13px] text-muted">Serving</span>
                <input value={item.serving} onChange={(e) => change(i, { serving: e.target.value })} aria-label="Serving" className={field} />
              </label>
              <label className="block">
                <span className="text-[13px] text-muted">Servings</span>
                <input value={item.servings} onChange={(e) => changeNumber(i, 'servings', e.target.value)} inputMode="decimal" aria-label="Servings" className={`${field} text-center`} />
              </label>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {(
                [
                  ['calories', 'kcal'],
                  ['protein', 'Protein'],
                  ['carbs', 'Carbs'],
                  ['fat', 'Fat'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="block">
                  <span className="text-[13px] text-muted">{label}</span>
                  <input value={item[key]} onChange={(e) => changeNumber(i, key, e.target.value)} inputMode="decimal" aria-label={`${label} per serving`} className={`${field} px-1 text-center`} />
                </label>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {MICROS.map((m) => (
                <label key={m.key} className="block">
                  <span className="text-[13px] text-muted">
                    {m.label} ({m.unit})
                  </span>
                  <input value={item[m.key]} onChange={(e) => changeNumber(i, m.key, e.target.value)} inputMode="decimal" aria-label={`${m.label} per serving, ${m.unit}`} className={`${field} px-1 text-center`} />
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <button onClick={add} disabled={saving} className={primaryButton}>
        {saving ? 'Logging…' : `Add to ${mealLabel} · ${formatKcal(total)} kcal`}
      </button>
      <button onClick={onClose} className={`w-full justify-center ${plainButton}`}>
        Cancel
      </button>
    </Sheet>
  )
}
