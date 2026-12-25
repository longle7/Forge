import { ApiError, REQUEST_TIMEOUT_MS, TIMEOUT_MESSAGE, timeoutSignal, type FoodResult, type Micros, type Nutrition } from './api'
import { getKey } from './claudeKey'
import { tidy } from './foodSearch'

// The AI features (Scan a Label, Snap a Meal, Say a Meal, Search with AI) ask Claude straight from this device, with
// your own Anthropic API key (claudeKey.ts), so Anthropic bills your account. The photo, or the words, and an
// instruction go in; structured output (a JSON schema) guarantees the answer's shape. Forge stores neither; Anthropic
// normally deletes both within 30 days.

/** A food read from a photo or a description, per one serving, for you to check before logging. */
export interface ScannedFood extends Nutrition, Micros {
  name: string // "" when the label doesn't show the product's name
  brand?: string | null // only of one of your recent foods, said again
  serving: string // "1/2 cup (40 g)", or "150 g" for a food on a plate
  servings?: number // how many of that serving, when it isn't 1 ("2 eggs", worked out on the phone)
}

const API_URL = 'https://api.anthropic.com/v1'
// The cheapest model that does each job well. Reading a label and listing foods from words is transcription and
// arithmetic: Haiku. Judging portions on a plate and looking up a menu on the web take Sonnet. max_tokens fits each
// answer (a label is ~150 tokens, a meal ~80 per food, plus low-effort thinking) with room to spare: a cut-off answer
// is unreadable, so it errs high.
interface Feature {
  model: string
  maxTokens: number
  searchTheWeb?: boolean
}
const LABEL: Feature = { model: 'claude-haiku-5-5', maxTokens: 2048 }
const SAID_MEAL: Feature = { model: 'claude-haiku-5-5', maxTokens: 4096 }
const MEAL_PHOTO: Feature = { model: 'claude-sonnet-5-5', maxTokens: 4096 }
const SEARCH: Feature = { model: 'claude-sonnet-5-5', maxTokens: 8192, searchTheWeb: true }
// Claude takes a few seconds to read a photo or a description, and up to ~20 to look a food up on the web.
const SCAN_TIMEOUT_MS = 60_000

const SYSTEM_PROMPT =
  'You read nutrition information for a food-logging app, from photos or from what people say they ate. People ' +
  'take these photos in kitchens, stores, and restaurants, so expect glare, angles, and partial views. Report ' +
  "what you can read or reasonably estimate; never invent a label you can't see."

const LABEL_INSTRUCTIONS =
  'Read the Nutrition Facts label in this photo. Report the values for one serving exactly as printed: the ' +
  'serving size as written (for example "2/3 cup (55 g)"), calories, grams of protein, total ' +
  "carbohydrate, total fat, dietary fiber, and total sugars, and milligrams of sodium. For name, use the product's name if it's visible on the package, otherwise an " +
  "empty string. If there's no readable nutrition label, set found to false, serving and name to empty " +
  'strings, and the numbers to 0.'

const MEAL_INSTRUCTIONS =
  'Identify each distinct food in this photo (for example: grilled chicken breast, white rice, broccoli) and ' +
  'estimate its portion in grams and its nutrition for that portion: calories, grams of protein, ' +
  'carbohydrate, fat, fiber, and sugar, and milligrams of sodium. Use realistic portion sizes based on the plate and utensils, and include cooking ' +
  "fats and sauces you can see as their own items. If there's no food in the photo, return no items."

const DESCRIPTION_INSTRUCTIONS =
  'Above is what someone said they ate, in their own words (often spoken and transcribed, so expect filler words ' +
  'and small transcription slips). List each distinct food or drink and estimate its portion in grams and its ' +
  'nutrition for that portion: calories, grams of protein, carbohydrate, fat, fiber, and sugar, and milligrams of ' +
  'sodium. Use the amounts they gave ("two eggs", "a large latte"); otherwise assume a typical portion. Name ' +
  'each item plainly, with how it was prepared when they said so (for example: scrambled eggs, buttered toast). ' +
  "If they didn't describe any food or drink, return no items."

const SEARCH_INSTRUCTIONS =
  'Above is what someone typed into a food search: a food, a dish, a packaged product, or a restaurant item. ' +
  'List 1 to 6 foods that match it, the best match first, then close variants (other sizes or styles). For ' +
  "restaurant and brand items, look up the official nutrition on the chain's or brand's own site and prefer it " +
  "over other sites; otherwise estimate from typical recipes. Give each food's values for its stated serving: " +
  'the serving as the menu or label names it (for example "1 bowl (510 g)"), its weight in grams, calories, ' +
  'grams of protein, carbohydrate, fat, fiber, and sugar, and milligrams of sodium. brand is the restaurant or ' +
  'brand, or an empty string. source is the website the numbers came from (for example "chipotle.com"), or ' +
  '"estimate". If what they typed isn\'t a food or drink, return no foods. When you have them, call report_foods ' +
  'once with all of them.'

// Every field required and nothing else allowed: structured output and strict tools need both.
const strictObject = (properties: Record<string, object>) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
})
const number = { type: 'number' }
const string = { type: 'string' }
const NUTRITION = { calories: number, protein: number, carbs: number, fat: number, fiber: number, sugar: number, sodium: number }

const LABEL_SCHEMA = strictObject({ found: { type: 'boolean' }, name: string, serving: string, ...NUTRITION })
const MEAL_SCHEMA = strictObject({ items: { type: 'array', items: strictObject({ name: string, grams: number, ...NUTRITION }) } })
const SEARCH_SCHEMA = strictObject({
  foods: { type: 'array', items: strictObject({ name: string, brand: string, serving: string, grams: number, ...NUTRITION, source: string }) },
})

// AI search answers by calling this tool, not with structured output, which web search's cited results don't go with.
// Strict, so its input always matches the schema.
const REPORT_FOODS = {
  name: 'report_foods',
  description: 'Report the foods that match the search, each with its serving and nutrition.',
  input_schema: SEARCH_SCHEMA,
  strict: true,
}

// A turn the API paused mid-search (pause_turn) is sent back to carry on, this many times at most.
const MAX_RESUMES = 2

// More than any one serving of food: an AI answer this high is a mistake, so it isn't shown.
const MAX_CALORIES = 5000

interface Block {
  type: string
  text?: string
  name?: string
  input?: unknown
}
interface Message {
  content: Block[]
  stop_reason: string
  container?: { id: string } | null
}

// What Claude answers with, as the schemas above say.
interface Reading extends Nutrition {
  name: string
  fiber: number | null
  sugar: number | null
  sodium: number | null
}
interface LabelReading extends Reading {
  found: boolean
  serving: string
}
interface MealItem extends Reading {
  grams: number
}
interface SearchedFood extends MealItem {
  brand: string
  serving: string
  source: string
}

/** One serving of a packaged food, read from a photo of its Nutrition Facts label. */
export async function scanLabel(photo: Blob): Promise<ScannedFood> {
  const label = await ask<LabelReading>(await image(photo), LABEL_INSTRUCTIONS, LABEL_SCHEMA, 'that photo', LABEL)
  if (!label.found) throw new Error("Couldn't find a nutrition label in that photo. Try again with the whole label in view.")
  if (!readable(label, 'serving')) throw new Error("Couldn't read that photo. Try again.")
  return { ...nutrition(label), name: cut(label.name.trim(), 200), serving: cut(label.serving.trim(), 100) || '1 serving' }
}

/** Each food on a plate, with an estimated portion, read from a photo. */
export const scanMeal = async (photo: Blob) =>
  foods(await ask<{ items: MealItem[] }>(await image(photo), MEAL_INSTRUCTIONS, MEAL_SCHEMA, 'that photo', MEAL_PHOTO), "Couldn't spot any food in that photo. Try again with the plate in view.")

/** Each food in what you said you ate ("two eggs and toast"), with an estimated portion. */
export const describeMeal = async (text: string) =>
  foods(
    await ask<{ items: MealItem[] }>({ type: 'text', text: text.trim().slice(0, 1000) }, DESCRIPTION_INSTRUCTIONS, MEAL_SCHEMA, 'that', SAID_MEAL),
    'Couldn\'t pick out any food in that. Try saying what you ate, like "two eggs and toast".',
  )

/** Foods matching what was typed into search, looked up on the web by Claude (3 searches at most), best match first. */
export async function aiSearchFoods(query: string): Promise<FoodResult[]> {
  const reading = await ask<{ foods: SearchedFood[] }>({ type: 'text', text: query.trim().slice(0, 100) }, SEARCH_INSTRUCTIONS, SEARCH_SCHEMA, 'that', SEARCH)
  const found = (Array.isArray(reading.foods) ? reading.foods : [])
    .filter((f) => readable(f, 'brand', 'serving', 'source') && amount(f.grams) && f.name.trim())
    // Cut to what a food log entry holds, so a wordy answer still logs.
    .map((f) => ({
      ...nutrition(f),
      name: cut(f.name.trim(), 200),
      brand: cut(tidy(f.brand), 100),
      serving: cut(f.serving.trim() || `${round(f.grams, 0)} g`, 100),
      verified: false,
      grams: f.grams > 0 ? round(f.grams) : null,
      ai: true,
      source: cut(tidy(f.source), 100) ?? undefined,
    }))
  if (!found.length) throw new Error("Couldn't find that food. Try other words, or use Quick Add.")
  return found
}

/** Resolves if Anthropic takes `key` (listing the models is free); rejects with an ApiError if not (401: rejected). */
export async function checkClaudeKey(key: string): Promise<void> {
  const rejected = new ApiError(401, "Anthropic didn't accept that key.")
  // A character no request can carry (a curly quote, copied with it) would fail just as no internet does.
  if (!/^[\x21-\x7e]+$/.test(key)) throw rejected
  const response = await call('/models', { headers: headers(key), signal: timeoutSignal(REQUEST_TIMEOUT_MS) })
  if (response.status === 401) throw rejected
  if (!response.ok) throw new ApiError(response.status, "Couldn't reach Anthropic to check your key. Try again in a minute.")
}

const headers = (key: string) => ({
  'x-api-key': key,
  'anthropic-version': '2026-10-21',
  // Anthropic answers a web page or app calling it directly only when asked to; the key is the user's own.
  'anthropic-dangerous-direct-browser-access': 'true',
})

async function call(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(`${API_URL}${path}`, init)
  } catch (error) {
    throw unreachable(error)
  }
}

// No answer, or one cut off: timed out, or no connection.
const unreachable = (error: unknown) => new ApiError(0, (error as Error).name === 'TimeoutError' ? TIMEOUT_MESSAGE : 'AI needs the internet. Quick Add works offline.')

// A request to /messages, tried twice more when Anthropic is busy (429, 5xx) or doesn't answer, as its own SDKs do,
// after the wait it asks for (5 s at most) or 1 s, while the request's time allows.
async function send(init: RequestInit): Promise<Response> {
  for (let retry = 0; ; retry++) {
    const response = await call('/messages', init).catch((error: ApiError) => error)
    const busy = response instanceof ApiError ? !init.signal?.aborted : response.status === 429 || response.status >= 500
    if (!busy || retry === 2) return response instanceof ApiError ? Promise.reject(response) : response
    const wait = response instanceof Response ? Number(response.headers.get('retry-after')) : 0
    await new Promise((resolve) => setTimeout(resolve, Math.min(wait || 1, 5) * 1000))
  }
}

// `food` (a photo, or the words) comes first, then the instructions for it. `what` names it in error messages. With
// `feature.searchTheWeb`, Claude may search the web (the API runs the searches; a turn it pauses is sent back as it came, to
// carry on) and answers by calling report_foods; otherwise it answers with structured output.
async function ask<T>(food: object, instructions: string, schema: { required: string[] }, what: string, feature: Feature): Promise<T> {
  const { model, maxTokens, searchTheWeb } = feature
  // A safety decline (very unlikely for food) is retried by a fallback model within the call; Haiku has none.
  const fallback = !model.startsWith('claude-haiku')
  const key = await getKey()
  if (!key) throw new Error('Add your Claude API key in Settings to use AI features.')
  const signal = timeoutSignal(SCAN_TIMEOUT_MS)
  const messages: { role: string; content: object[] }[] = [{ role: 'user', content: [food, { type: 'text', text: instructions }] }]
  let container: string | undefined
  let message: Message
  for (let resumes = 0; ; resumes++) {
    const response = await send({
      method: 'POST',
      headers: { ...headers(key), 'content-type': 'application/json', ...(fallback && { 'anthropic-beta': 'server-side-fallback-2026-07-01' }) },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        ...(fallback && { fallbacks: 'default' }), // the API picks the fallback by refusal category
        system: SYSTEM_PROMPT,
        // Reading a label or looking up a food is quick work: low effort keeps each scan fast and inexpensive.
        output_config: searchTheWeb ? { effort: 'low' } : { effort: 'low', format: { type: 'json_schema', schema } },
        messages,
        // Web search can filter results in a container; a resumed turn goes on in the same one.
        ...(searchTheWeb && { tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 3 }, REPORT_FOODS], tool_choice: { type: 'auto' }, container }),
      }),
      signal,
    })
    if (!response.ok) throw await failure(response)
    // A body that isn't JSON is unreadable (next line); one cut off as it came in says why.
    message = await response.json().catch((error: unknown) => {
      if (error instanceof SyntaxError) return undefined
      throw unreachable(error)
    })
    if (!Array.isArray(message?.content)) throw new Error(`Couldn't read ${what}. Try again.`)
    container = message.container?.id ?? container
    if (message.stop_reason !== 'pause_turn' || resumes === MAX_RESUMES) break
    messages.push({ role: 'assistant', content: message.content })
  }

  if (message.stop_reason === 'refusal') throw new Error(`Couldn't read ${what}. Try again, or add it another way.`)
  // A report_foods call cut off at max_tokens can still parse, so it isn't trusted. No call (a turn still paused, or
  // Claude answered in words) is unreadable too. Structured output cut off at max_tokens doesn't parse.
  const answer = !searchTheWeb
    ? parse(message.content.filter((b) => b.type === 'text').map((b) => b.text).join(''))
    : message.stop_reason === 'max_tokens' ? undefined
    : message.content.filter((b) => b.type === 'tool_use' && b.name === REPORT_FOODS.name).pop()?.input
  if (typeof answer !== 'object' || answer === null || !schema.required.every((field) => field in answer)) throw new Error(`Couldn't read ${what}. Try again.`)
  return answer as T
}

const parse = (json: string): unknown => {
  try {
    return JSON.parse(json)
  } catch {
    return undefined
  }
}

// What to show for an error answer from Anthropic ({ type: "error", error: { type, message } }).
async function failure(response: Response): Promise<ApiError> {
  const { status } = response
  const detail: string = (await response.json().catch(() => undefined))?.error?.message ?? ''
  const message =
    status === 401 ? 'Your Claude API key was rejected. Check it in Settings.'
    : status === 400 && /credit balance/i.test(detail) ? 'Your Anthropic account is out of credits. Add credits at console.anthropic.com.'
    : status === 400 ? "Couldn't read that. Try again, or add it another way."
    : status === 429 ? 'Your Anthropic account hit its rate limit. Try again in a minute.'
    : status >= 500 ? 'Claude is busy right now. Try again in a minute.' // overloaded (529) or down
    : "Claude didn't take that request. Try again, or add it another way."
  return new ApiError(status, message)
}

// A meal's foods, ready to check and log; `nothingFound` when there are none.
function foods(meal: { items: MealItem[] }, nothingFound: string): ScannedFood[] {
  const items = (Array.isArray(meal.items) ? meal.items : [])
    .filter((i) => readable(i) && amount(i.grams) && i.name.trim())
    .map((i) => ({ ...nutrition(i), name: cut(i.name.trim(), 200), serving: `${round(i.grams, 0)} g` }))
  if (!items.length) throw new Error(nothingFound)
  return items
}

// An answer is only shown when it's an object, its numbers are real amounts (not negative, not a string, not 1e400,
// which JSON reads as Infinity), its calories could be one serving, and its text is text.
const amount = (n: unknown, max = 100_000) => typeof n === 'number' && n >= 0 && n <= max
const readable = (r: Reading, ...texts: string[]) =>
  typeof r === 'object' && r !== null &&
  [r.name, ...texts.map((t) => (r as unknown as Record<string, unknown>)[t])].every((t) => typeof t === 'string') &&
  amount(r.calories, MAX_CALORIES) && [r.protein, r.carbs, r.fat].every((n) => amount(n)) && [r.fiber, r.sugar, r.sodium].every((n) => n == null || amount(n))

const nutrition = (n: Reading) => ({
  calories: round(n.calories, 0),
  protein: round(n.protein),
  carbs: round(n.carbs),
  fat: round(n.fat),
  fiber: optional(n.fiber),
  sugar: optional(n.sugar),
  sodium: optional(n.sodium, 0),
})

const round = (value: number, decimals = 1) => Math.round(Math.max(0, value) * 10 ** decimals) / 10 ** decimals
const optional = (value: number | null | undefined, decimals = 1) => (value == null ? null : round(value, decimals))

// At most `max` characters.
function cut(text: string, max: number): string
function cut(text: string | null, max: number): string | null
function cut(text: string | null, max: number) {
  return text && text.length > max ? text.slice(0, max).trimEnd() : text
}

/** The photo as base64. */
export async function base64(photo: Blob): Promise<string> {
  const bytes = new Uint8Array(await photo.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

// The photo as Claude's image block.
const image = async (photo: Blob) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: await base64(photo) } })
