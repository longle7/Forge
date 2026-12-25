import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import {
  deleteSavedMeal,
  getRecentFoods,
  getSavedMeals,
  isNative,
  MEALS,
  randomId,
  saveFoodEntry,
  type FoodEntry,
  type FoodResult,
  type Meal,
  type SavedMeal,
} from '../api'
import { read, write } from '../cache'
import { aiSearchFoods } from '../claude'
import { useHasClaudeKey } from '../claudeKey'
import { AiErrorNotice, Card, field, FoodRow, Group, Notice, Page, plainButton, primaryButton, SearchInput, Segmented, Status, Switch } from '../components'
import { localDate, realDay } from '../dates'
import { isBarcode, searchFoods } from '../foodSearch'
import { FoodSheet, type FoodChoice } from '../FoodSheet'
import { Icon } from '../icons'
import { searchedFor } from '../mealParse'
import { BarcodeScanner } from '../photo'
import { ScanFlow } from '../ScanFlow'
import { decimalText } from '../units'
import { failure, useNow, usePolling, useAction } from '../usePolling'
import { foodDetail, MICROS, mostLogged, nameMatches, optionalNumber, servingLabel, timesLogged, totals } from '../nutrition'

type Tab = 'search' | 'recent' | 'meals' | 'quick'
const TABS: { value: Tab; label: string }[] = [
  { value: 'search', label: 'Search' },
  { value: 'recent', label: 'Recent' },
  { value: 'meals', label: 'Meals' },
  { value: 'quick', label: 'Quick' },
]
const TAB_KEY = 'forge.foodTab'
const lastTab = () => TABS.find((t) => t.value === read(TAB_KEY))?.value
const VERIFIED_KEY = 'forge.foodVerifiedOnly'
type Choice = FoodChoice & { servings: number; source: FoodEntry['source'] }

/** Add food to a day's meal (/calories/add?date=…&meal=…): search, a recent food, a saved meal, or your own numbers. */
export default function AddFoodPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const now = useNow(60_000)
  const today = localDate(now)
  const date = realDay(params.get('date')) ?? today
  const [meal, setMeal] = useState<Meal>(() => (MEALS.some((m) => m.id === params.get('meal')) ? (params.get('meal') as Meal) : mealAt(now)))
  // Opens on the tab you used last, else Search: before you type, it shows the foods you log most at this meal.
  const [tab, setTab] = useState<Tab>(() => lastTab() ?? 'search')
  const chooseTab = (next: Tab) => {
    setTab(next)
    write(TAB_KEY, next)
  }
  const [chosen, setChosen] = useState<Choice>()
  const [query, setQuery] = useState('')
  // The scan tiles make way for what you search for. Not for a barcode: if nobody has it, Scan a Label is next.
  const typing = tab === 'search' && query.trim() !== '' && !isBarcode(query.trim())
  // One ID for what's logged here: a save that fails (a full phone) and is tried again is the same entry, not a second.
  const [entryId] = useState(randomId)
  const back = date === today ? '/calories' : `/calories?date=${date}`

  const log = async (food: FoodChoice, servings: number, mealId: Meal, source: FoodEntry['source']) => {
    await saveFoodEntry(entryId, { date, meal: mealId, name: food.name, serving: food.serving, servings, calories: food.calories, protein: food.protein, carbs: food.carbs, fat: food.fat, fiber: food.fiber, sugar: food.sugar, sodium: food.sodium, source })
    navigate(back, { replace: true })
  }
  // A saved meal logs each of its foods, in order.
  const logMeal = async (saved: SavedMeal) => {
    for (const [i, item] of saved.items.entries()) await saveFoodEntry(`${entryId}-${i}`, { ...item, date, meal, source: 'manual' })
    navigate(back, { replace: true })
  }

  return (
    <Page title="Add Food" back={{ to: back, label: 'Calories' }}>
      <Segmented label="Meal" options={MEALS.map((m) => ({ value: m.id, label: m.label }))} value={meal} onChange={setMeal} />
      {!typing && <ScanFlow date={date} meal={meal} onLogged={() => navigate(back, { replace: true })} />}
      <Segmented label="How to add" options={TABS} value={tab} onChange={chooseTab} />

      {tab === 'search' && (
        <FoodSearch
          meal={meal}
          query={query}
          onQuery={setQuery}
          onChoose={(food, servings) => setChosen({ ...food, servings, source: 'search' })}
          onChooseRecent={(entry) => setChosen({ ...entry, source: entry.source })}
          onQuickAdd={() => chooseTab('quick')}
        />
      )}
      {tab === 'recent' && <RecentFoods onChoose={(entry) => setChosen({ ...entry, source: entry.source })} />}
      {tab === 'meals' && <SavedMeals onLog={logMeal} />}
      {tab === 'quick' && <QuickAdd onAdd={(food) => log(food, 1, meal, 'manual')} />}

      {chosen && (
        <FoodSheet
          title="Add Food"
          food={chosen}
          initialServings={chosen.servings}
          initialMeal={meal}
          submitLabel="Add"
          onSubmit={(food, mealId) => log(food, food.servings, mealId, chosen.source)}
          onClose={() => setChosen(undefined)}
        />
      )}
    </Page>
  )
}

/** The meal you're probably logging at this hour. */
function mealAt(now: Date): Meal {
  const hour = now.getHours() + now.getMinutes() / 60
  return hour < 10.5 ? 'breakfast' : hour < 15 ? 'lunch' : hour < 21 ? 'dinner' : 'snack'
}

/**
 * Search by name, or by a barcode: typed, or scanned on the iPhone, which opens its food at once. Your recent foods
 * that match show first, at once, the ones you log most on top: they're what you actually eat. Before you type, the
 * foods you log most at this meal. An amount typed first ("2 eggs") is how many to log (see searchedFor). When search
 * doesn't have a food, Search with AI asks Claude to look it up on the web.
 */
function FoodSearch({ meal, query, onQuery: setQuery, onChoose, onChooseRecent, onQuickAdd }: {
  meal: Meal
  query: string
  onQuery: (query: string) => void
  onChoose: (food: FoodResult, servings: number) => void
  onChooseRecent: (entry: FoodEntry) => void
  onQuickAdd: () => void
}) {
  const recent = usePolling(getRecentFoods, '/food-log/recent')
  // `searching`: the foods so far; more may come from USDA or Open Food Facts.
  const [found, setFound] = useState<{ query: string; foods?: FoodResult[]; error?: string; searching?: boolean }>()
  // AI search's answer, for the query it was asked for (no foods or error yet: still looking).
  const [aiFound, setAiFound] = useState<{ query: string; foods?: FoodResult[]; error?: string }>()
  const [scanError, setScanError] = useState<string>()
  const hasKey = useHasClaudeKey()
  const [verifiedOnly, setVerifiedOnly] = useState(() => read(VERIFIED_KEY) === 'true')
  const chooseVerifiedOnly = (on: boolean) => {
    setVerifiedOnly(on)
    write(VERIFIED_KEY, on ? 'true' : null)
  }
  const scanned = useRef<string>(undefined)
  const [scans, setScans] = useState(0) // so a barcode scanned again, already in the box, searches again
  const q = query.trim()
  const { food: wanted, servings } = searchedFor(q)

  const scan = async () => {
    setScanError(undefined)
    try {
      const { code } = await BarcodeScanner.scan()
      scanned.current = code
      setQuery(code)
      setScans((n) => n + 1)
    } catch (e) {
      if ((e as { code?: string }).code !== 'CANCELED') setScanError((e as Error).message)
    }
  }

  // Search as you type, once you pause: each new keystroke cancels the last search. Foods show as they come; USDA's
  // portions can come after the search is done.
  useEffect(() => {
    if (q.length < 2) return
    const controller = new AbortController()
    let done = false
    const timer = setTimeout(
      () =>
        searchFoods(wanted, controller.signal, (foods) => setFound({ query: q, foods, searching: !done })).then(
          (foods) => {
            done = true
            setFound({ query: q, foods })
          },
          (error: Error) => !controller.signal.aborted && setFound({ query: q, error: error.message }),
        ),
      250,
    )
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [q, wanted, scans])

  const current = found?.query === q ? found : undefined
  const ai = aiFound?.query === q ? aiFound : undefined
  // Only when tapped: each AI search costs money on your Anthropic account. An answer for an older query is dropped.
  const askAi = () => {
    const asked = q
    const answer = (next: NonNullable<typeof aiFound>) => setAiFound((last) => (last?.query === asked ? next : last))
    setAiFound({ query: asked })
    aiSearchFoods(asked).then(
      (foods) => answer({ query: asked, foods }),
      (error: Error) => answer({ query: asked, error: error.message }),
    )
  }
  // With a Claude key saved, once a name search has answered, and before AI has been asked about it, or again after it failed.
  const canAskAi = !!hasKey && !!current && !current.searching && !isBarcode(q) && (!ai || !!ai.error)
  const aiButtonLabel = `Search with AI for “${q}”`
  // 8 at most, so the search results stay in sight.
  const yours = q.length >= 2 ? mostLogged((recent.data ?? []).filter((entry) => nameMatches(entry.name, wanted))).slice(0, 8) : []
  const often = q.length < 2 ? mostLogged(recent.data ?? [], meal).filter((entry) => timesLogged(entry, meal) > 0).slice(0, 8) : []
  // A scanned barcode's food opens by itself, once, when the search is done: Open Food Facts can answer first with its
  // copy, which USDA's then replaces.
  useEffect(() => {
    if (!scanned.current || current?.query !== scanned.current || current.searching || current.foods?.length !== 1) return
    scanned.current = undefined
    onChoose(current.foods[0], 1)
  }, [current, onChoose])
  // A barcode finds a packaged food, never a verified one, so Verified only doesn't apply to it.
  const canFilter = !isBarcode(q) && !!current?.foods?.length
  const shown = canFilter && verifiedOnly ? current?.foods?.filter((food) => food.verified) : current?.foods
  const row = (food: FoodResult, i: number) => {
    const count = servings(food.serving)
    const detail = foodDetail({ ...food, serving: servingLabel({ serving: food.serving, servings: count }) })
    return <FoodRow key={i} name={food.name} verified={food.verified} ai={food.ai} detail={detail} calories={food.calories * count} onClick={() => onChoose(food, count)} />
  }
  return (
    <>
      <div className="flex gap-2">
        <div className="min-w-0 flex-1">
          <SearchInput value={query} onChange={setQuery} placeholder="Search foods, like greek yogurt" />
        </div>
        {isNative && (
          <button onClick={scan} aria-label="Scan a barcode" className="grid size-11 shrink-0 place-items-center rounded-xl bg-fill text-coral-ink active:opacity-70">
            <Icon name="barcode" className="size-6" />
          </button>
        )}
      </div>
      {scanError && <Notice tone="error">{scanError}</Notice>}
      {often.length > 0 && (
        <Group title={`Often at ${MEALS.find((m) => m.id === meal)?.label}`}>
          {often.map((entry) => (
            <FoodRow key={entry.id} name={entry.name} detail={servingLabel(entry)} calories={entry.calories * entry.servings} onClick={() => onChooseRecent(entry)} />
          ))}
        </Group>
      )}
      {yours.length > 0 && (
        <Group title="Your foods">
          {yours.map((entry) => (
            <FoodRow key={entry.id} name={entry.name} detail={servingLabel(entry)} calories={entry.calories * entry.servings} onClick={() => onChooseRecent(entry)} />
          ))}
        </Group>
      )}
      {q.length >= 2 && (!current || (current.searching && !current.foods?.length)) && <Status loading rows={3} />}
      {current?.searching && !!current.foods?.length && <p className="px-1 text-[13px] text-muted">Searching…</p>}
      {/* Can't reach USDA or Open Food Facts: not a failure, your foods above still work. */}
      {current?.error && <Notice>{current.error}</Notice>}
      {current?.foods?.length === 0 && !current.searching &&
        (isBarcode(q) ? (
          <p className="px-1 text-muted">{`No food with barcode ${q} in USDA or Open Food Facts. Search by its name, or Scan a Label.`}</p>
        ) : (
          <div className="space-y-2">
            <p className="px-1 text-muted">Nothing found for “{q}”.</p>
            {canAskAi && (
              <button onClick={askAi} className={primaryButton}>
                <Icon name="sparkles" className="size-5" />
                {aiButtonLabel}
              </button>
            )}
            <button onClick={onQuickAdd} className={plainButton}>
              Use Quick Add
            </button>
          </div>
        ))}
      {canFilter && (
        <div className="flex min-h-11 items-center justify-between px-1">
          <span>Verified only</span>
          <Switch checked={verifiedOnly} onChange={chooseVerifiedOnly} label="Verified only" />
        </div>
      )}
      {canFilter && shown?.length === 0 && (
        <p className="px-1 text-muted">
          No USDA-verified foods for “{q}”.{' '}
          <button onClick={() => chooseVerifiedOnly(false)} className={plainButton}>
            Show all
          </button>
        </p>
      )}
      {shown && shown.length > 0 && (
        <Group>{shown.map(row)}</Group>
      )}
      {canAskAi && current.foods?.length !== 0 && (
        <button onClick={askAi} className={plainButton}>
          <Icon name="sparkles" className="size-5" />
          {aiButtonLabel}
        </button>
      )}
      {ai && !ai.foods && !ai.error && (
        <p role="status" className="px-1 text-muted">
          Looking it up… this can take a few seconds.
        </p>
      )}
      {ai?.error && <AiErrorNotice error={ai.error} />}
      {ai?.foods && (
        <Group title="AI results">{ai.foods.map(row)}</Group>
      )}
    </>
  )
}

function RecentFoods({ onChoose }: { onChoose: (entry: FoodEntry) => void }) {
  const recent = usePolling(getRecentFoods, '/food-log/recent')
  return (
    <>
      <Status loading={recent.data === undefined && !recent.error} error={failure(recent)} rows={3} onRetry={recent.reload} />
      {recent.data?.length === 0 && <p className="px-1 text-muted">Foods you log show up here, ready to log again in one tap.</p>}
      {recent.data && recent.data.length > 0 && (
        <Group>
          {recent.data.map((entry) => (
            <FoodRow key={entry.id} name={entry.name} detail={servingLabel(entry)} calories={entry.calories * entry.servings} onClick={() => onChoose(entry)} />
          ))}
        </Group>
      )}
    </>
  )
}

function SavedMeals({ onLog }: { onLog: (meal: SavedMeal) => Promise<void> }) {
  const meals = usePolling(getSavedMeals, '/saved-meals')
  const { busy, error, run: act } = useAction()
  const remove = (meal: SavedMeal) => {
    if (!confirm(`Delete ${meal.name}? Foods you logged from it stay logged.`)) return
    void act(async () => {
      await deleteSavedMeal(meal.id)
      meals.reload()
    })
  }

  return (
    <>
      <Status loading={meals.data === undefined && !meals.error} error={failure(meals)} rows={2} onRetry={meals.reload} />
      {meals.data?.length === 0 && <p className="px-1 text-muted">Save a meal you eat often from the Calories tab (Save as Meal, under the meal), then log it here in one tap.</p>}
      {error && <Notice tone="error">{error}</Notice>}
      {meals.data && meals.data.length > 0 && (
        <Group footer="Tap a meal to log all of it.">
          {meals.data.map((meal) => (
            <div key={meal.id} className="flex items-center">
              <div className="min-w-0 flex-1">
                <FoodRow name={meal.name} detail={meal.items.map((i) => i.name).join(', ')} calories={totals(meal.items).calories} onClick={() => !busy && act(() => onLog(meal))} />
              </div>
              <button onClick={() => remove(meal)} disabled={busy} aria-label={`Delete ${meal.name}`} className="grid size-11 shrink-0 place-items-center text-muted active:bg-fill">
                <Icon name="trash" className="size-5" />
              </button>
            </div>
          ))}
        </Group>
      )}
    </>
  )
}

function QuickAdd({ onAdd }: { onAdd: (food: FoodChoice) => Promise<void> }) {
  const [form, setForm] = useState({ name: '', calories: '', protein: '', carbs: '', fat: '', fiber: '', sugar: '', sodium: '' })
  const { busy: saving, error, setError, run } = useAction()
  const set = (key: keyof typeof form) => (e: ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: key === 'name' ? e.target.value : decimalText(e.target.value) })
  const number = (text: string) => Number(text) || 0

  const add = async () => {
    if (!(number(form.calories) > 0)) return setError('Enter the calories.')
    await run(() => onAdd({ name: form.name.trim() || 'Quick add', serving: '1 serving', calories: number(form.calories), protein: number(form.protein), carbs: number(form.carbs), fat: number(form.fat), fiber: optionalNumber(form.fiber), sugar: optionalNumber(form.sugar), sodium: optionalNumber(form.sodium) }))
  }

  return (
    <Card>
      <div className="space-y-2">
        <input value={form.name} onChange={set('name')} placeholder="What was it? (optional)" aria-label="Food name" maxLength={200} className={field} />
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ['calories', 'Calories (kcal)'],
              ['protein', 'Protein (g)'],
              ['carbs', 'Carbs (g)'],
              ['fat', 'Fat (g)'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="block">
              <span className="text-[15px] text-muted">{label}</span>
              <input value={form[key]} onChange={set(key)} inputMode="decimal" className={field} />
            </label>
          ))}
        </div>
        <details>
          <summary className="inline-flex min-h-11 cursor-pointer items-center text-[15px] text-coral-ink">More nutrients</summary>
          <div className="grid grid-cols-3 gap-2">
            {MICROS.map((m) => (
              <label key={m.key} className="block">
                <span className="text-[15px] text-muted">
                  {m.label} ({m.unit})
                </span>
                <input value={form[m.key]} onChange={set(m.key)} inputMode="decimal" className={field} />
              </label>
            ))}
          </div>
        </details>
        {error && <Notice tone="error">{error}</Notice>}
        <button onClick={add} disabled={saving} className={primaryButton}>
          {saving ? 'Adding…' : 'Add'}
        </button>
      </div>
    </Card>
  )
}
