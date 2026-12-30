import { afterEach, describe, expect, it, vi } from 'vitest'

// The browser build of claudeKey.ts: a key in localStorage (a made-up one: tests never call Anthropic).
const storage = new Map([['forge.claudeKey', 'sk-ant-test']])
vi.stubGlobal('localStorage', {
  getItem: (k: string) => storage.get(k) ?? null,
  setItem: (k: string, v: string) => void storage.set(k, v),
  removeItem: (k: string) => void storage.delete(k),
})
vi.stubGlobal('window', new EventTarget())

const { aiSearchFoods, checkClaudeKey, describeMeal, scanLabel, scanMeal } = await import('./claude')

// Answers each request with the next of `answers` ([status, body]) and keeps what was sent.
function anthropic(...answers: [number, object][]) {
  const sent: { url: string; headers: Record<string, string>; body: any }[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    sent.push({ url, headers: init.headers as Record<string, string>, body: init.body && JSON.parse(init.body as string) })
    const [status, body] = answers[Math.min(sent.length, answers.length) - 1]
    return new Response(JSON.stringify(body), { status })
  })
  return sent
}
const answer = (json: object, stop_reason = 'end_turn') => [200, { content: [{ type: 'text', text: JSON.stringify(json) }], stop_reason }] as [number, object]
const reported = (foods: unknown[], stop_reason = 'end_turn') =>
  [200, { content: [{ type: 'text', text: 'Found it.' }, { type: 'tool_use', id: 'toolu_1', name: 'report_foods', input: { foods } }], stop_reason }] as [number, object]
const searchFood = (over: object = {}) => ({
  name: 'Big Mac', brand: "McDonald's", serving: '1 sandwich (219 g)', grams: 219, calories: 590, protein: 25, carbs: 46, fat: 34, fiber: 3, sugar: 9, sodium: 1050, source: 'mcdonalds.com', ...over,
})
const photo = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: 'image/jpeg' })

afterEach(() => storage.set('forge.claudeKey', 'sk-ant-test'))

describe('Scan a Label', () => {
  it('sends the photo to Haiku with the schema and key, and reads one serving, rounded', async () => {
    const sent = anthropic(answer({ found: true, name: ' Rolled Oats ', serving: '1/2 cup (40 g)', calories: 150.4, protein: 5.04, carbs: 27, fat: 3, fiber: 4, sugar: 1, sodium: 0.4 }))

    expect(await scanLabel(photo)).toEqual({ name: 'Rolled Oats', serving: '1/2 cup (40 g)', calories: 150, protein: 5, carbs: 27, fat: 3, fiber: 4, sugar: 1, sodium: 0 })

    const [{ url, headers, body }] = sent
    expect(url).toBe('https://api.anthropic.com/v1/messages')
    expect(headers).toMatchObject({
      'x-api-key': 'sk-ant-test',
      'anthropic-version': '2026-10-21',
      'anthropic-dangerous-direct-browser-access': 'true',
      'content-type': 'application/json',
    })
    expect(headers['anthropic-beta']).toBeUndefined() // Haiku has no server-side fallback
    expect(body).toMatchObject({ model: 'claude-haiku-5-5', max_tokens: 2048, output_config: { effort: 'low', format: { type: 'json_schema' } } })
    expect(body.fallbacks).toBeUndefined()
    expect(body.tools).toBeUndefined() // no web search for a label
    expect(body.output_config.format.schema).toMatchObject({ additionalProperties: false, required: expect.arrayContaining(['found', 'sodium']) })
    expect(body.messages[0].content[0]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: '/9j/4A==' } })
    expect(body.messages[0].content[1].text).toMatch(/^Read the Nutrition Facts label/)
  })

  it('says so when there is no label, Claude declines, or the answer is cut off', async () => {
    anthropic(answer({ found: false, name: '', serving: '', calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0 }))
    await expect(scanLabel(photo)).rejects.toThrow("Couldn't find a nutrition label")
    anthropic([200, { content: [], stop_reason: 'refusal' }])
    await expect(scanLabel(photo)).rejects.toThrow("Couldn't read that photo. Try again, or add it another way.")
    anthropic([200, { content: [{ type: 'text', text: '{"found": tr' }], stop_reason: 'max_tokens' }])
    await expect(scanLabel(photo)).rejects.toThrow("Couldn't read that photo. Try again.")
  })
})

describe('Snap a Meal and Say a Meal', () => {
  it('lists each food with its portion, dropping nameless ones', async () => {
    const sent = anthropic(answer({ items: [
      { name: 'Grilled chicken breast', grams: 150.4, calories: 248, protein: 46, carbs: 0, fat: 5.4, fiber: 0, sugar: 0, sodium: 104 },
      { name: ' ', grams: 10, calories: 10, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0 },
    ] }))
    expect(await scanMeal(photo)).toEqual([{ name: 'Grilled chicken breast', serving: '150 g', calories: 248, protein: 46, carbs: 0, fat: 5.4, fiber: 0, sugar: 0, sodium: 104 }])
    expect(sent[0].headers['anthropic-beta']).toBe('server-side-fallback-2026-07-01')
    expect(sent[0].body).toMatchObject({ model: 'claude-sonnet-5-5', max_tokens: 4096, fallbacks: 'default' })
  })

  it('sends the words instead of a photo, and says so when there is no food', async () => {
    const sent = anthropic(answer({ items: [] }))
    await expect(describeMeal(' two scrambled eggs ')).rejects.toThrow("Couldn't pick out any food in that.")
    expect(sent[0].body.messages[0].content.map((c: { type: string }) => c.type)).toEqual(['text', 'text'])
    expect(sent[0].body.messages[0].content[0].text).toBe('two scrambled eggs')
    expect(sent[0].body.output_config.format.schema.required).toEqual(['items'])
    expect(sent[0].body).toMatchObject({ model: 'claude-haiku-5-5', max_tokens: 4096 })
  })
})

describe('Search with AI', () => {
  it('offers web search and a strict report_foods tool, and reads its report as search results, dropping bad ones', async () => {
    const sent = anthropic(reported([
      searchFood({ name: ' Chicken Burrito Bowl ', brand: 'CHIPOTLE', serving: '1 bowl (510 g)', grams: 510.44, calories: 650.4, protein: 51.04, sodium: 1810.6, source: 'chipotle.com' }),
      searchFood({ name: 'Chicken Bowl, light rice', brand: '', serving: '', grams: 400, source: 'estimate' }),
      searchFood({ name: ' ' }), // no name
      searchFood({ protein: -1 }), // negative
      searchFood({ calories: 9000 }), // more than one serving could be
      searchFood({ name: 'n'.repeat(250), brand: 'b'.repeat(150), serving: 's'.repeat(150), source: 'w'.repeat(150) }), // wordy
    ]))

    const foods = await aiSearchFoods('  chipotle chicken bowl ')

    expect(foods.slice(0, 2)).toEqual([
      { name: 'Chicken Burrito Bowl', brand: 'Chipotle', serving: '1 bowl (510 g)', calories: 650, protein: 51, carbs: 46, fat: 34, fiber: 3, sugar: 9, sodium: 1811, verified: false, grams: 510.4, ai: true, source: 'chipotle.com' },
      expect.objectContaining({ name: 'Chicken Bowl, light rice', brand: null, serving: '400 g', grams: 400, source: 'estimate' }),
    ])
    expect(foods.slice(2).map((f) => [f.name.length, f.brand?.length, f.serving.length, f.source?.length])).toEqual([[200, 100, 100, 100]])
    const { body } = sent[0]
    expect(body.messages[0].content[0].text).toBe('chipotle chicken bowl')
    expect(body).toMatchObject({ model: 'claude-sonnet-5-5', max_tokens: 8192, fallbacks: 'default' })
    expect(body.tools[0]).toEqual({ type: 'web_search_20260318', name: 'web_search', max_uses: 3 })
    expect(body.tools[1]).toMatchObject({ name: 'report_foods', strict: true, input_schema: { type: 'object', additionalProperties: false, required: ['foods'] } })
    expect(body.tools[1].input_schema.properties.foods.items.required).toContain('source')
    expect(body.tool_choice).toEqual({ type: 'auto' })
    expect(body.output_config).toEqual({ effort: 'low' }) // the answer comes as report_foods' input
  })

  it('sends a paused turn back unchanged, in the same container, to carry on', async () => {
    const searching = { type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: { query: 'big mac nutrition' } }
    const sent = anthropic([200, { content: [searching], stop_reason: 'pause_turn', container: { id: 'container_1' } }], reported([searchFood()]))

    expect((await aiSearchFoods('big mac')).map((f) => f.name)).toEqual(['Big Mac'])
    expect(sent[1].body.messages).toEqual([sent[0].body.messages[0], { role: 'assistant', content: [searching] }])
    expect(sent[1].body.container).toBe('container_1')
  })

  it('gives up after two resumes, and without a report, or one cut off, it is unreadable', async () => {
    const sent = anthropic([200, { content: [], stop_reason: 'pause_turn' }])
    await expect(aiSearchFoods('big mac')).rejects.toThrow("Couldn't read that. Try again.")
    expect(sent).toHaveLength(3)
    anthropic([200, { content: [{ type: 'text', text: 'A Big Mac has 590 calories.' }], stop_reason: 'end_turn' }])
    await expect(aiSearchFoods('big mac')).rejects.toThrow("Couldn't read that. Try again.")
    anthropic(reported([searchFood()], 'max_tokens'))
    await expect(aiSearchFoods('big mac')).rejects.toThrow("Couldn't read that. Try again.")
    anthropic(reported([]))
    await expect(aiSearchFoods('asdfgh')).rejects.toThrow("Couldn't find that food.")
  })
})

describe('errors', () => {
  it('asks for a key before calling Anthropic', async () => {
    storage.delete('forge.claudeKey')
    const sent = anthropic(answer({ items: [] }))
    await expect(scanMeal(photo)).rejects.toThrow('Add your Claude API key in Settings')
    expect(sent).toHaveLength(0)
  })

  it('tries again when Anthropic is busy or unreachable, after the wait it asks for', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    let calls = 0
    vi.stubGlobal('fetch', async () => {
      calls++
      if (calls === 1) throw new TypeError('Load failed')
      if (calls === 2) return new Response('{}', { status: 529, headers: { 'retry-after': '3' } })
      return new Response(JSON.stringify(answer({ items: [] })[1]), { status: 200 })
    })
    const asked = describeMeal('toast').catch((e: Error) => e.message)
    await vi.advanceTimersByTimeAsync(1000) // no answer: 1 s
    expect(calls).toBe(2)
    await vi.advanceTimersByTimeAsync(3000) // as asked
    expect(await asked).toMatch("Couldn't pick out any food")
    expect(calls).toBe(3)
    vi.useRealTimers()
  })

  it.each([
    [429, 'rate_limit_error', 'Your Anthropic account hit its rate limit.'],
    [529, 'overloaded_error', 'Claude is busy right now.'],
  ])('gives up on a %i (%s) after two more tries', async (status, type, shown) => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    const sent = anthropic([status, { type: 'error', error: { type, message: 'Try later' } }])
    const asked = describeMeal('toast').catch((e: Error) => e.message)
    await vi.advanceTimersByTimeAsync(2000)
    expect(await asked).toMatch(shown)
    expect(sent).toHaveLength(3)
    vi.useRealTimers()
  })

  it.each([
    [401, 'authentication_error', 'invalid x-api-key', 'Your Claude API key was rejected. Check it in Settings.'],
    [400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API.', 'Your Anthropic account is out of credits.'],
    [400, 'invalid_request_error', 'Could not process image', "Couldn't read that. Try again, or add it another way."],
    [403, 'permission_error', 'Not allowed', "Claude didn't take that request."],
  ])('a %i (%s) reads well', async (status, type, message, shown) => {
    anthropic([status, { type: 'error', error: { type, message } }])
    await expect(describeMeal('toast')).rejects.toMatchObject({ status, message: expect.stringContaining(shown) })
  })

  it('without internet, says AI needs it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Load failed')))
    const asked = describeMeal('toast').catch((e) => e)
    await vi.advanceTimersByTimeAsync(2000) // after two more tries
    expect(await asked).toMatchObject({ status: 0, message: 'AI needs the internet. Quick Add works offline.' })
    vi.useRealTimers()
  })
})

describe('checking a key', () => {
  it('lists the models with that key, and a rejected key is a 401', async () => {
    const sent = anthropic([200, { data: [] }])
    await checkClaudeKey('sk-ant-new')
    expect(sent[0].url).toBe('https://api.anthropic.com/v1/models')
    expect(sent[0].headers).toMatchObject({ 'x-api-key': 'sk-ant-new', 'anthropic-dangerous-direct-browser-access': 'true' })
    anthropic([401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }])
    await expect(checkClaudeKey('sk-ant-wrong')).rejects.toMatchObject({ status: 401 })
  })

  it("a key with a character that can't be sent is a wrong key, not a missing connection", async () => {
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => new Response(new Request(url, init).url)) // throws on it, as fetch does
    for (const key of ['“sk-ant-new”', 'sk-ant-\u200bnew', 'sk-ant-…']) {
      await expect(checkClaudeKey(key)).rejects.toMatchObject({ status: 401, message: "Anthropic didn't accept that key." })
    }
  })
})

// What Anthropic sends is outside input: an answer that isn't what the schema says never shows numbers or crashes.
describe('answers that are not what was asked for', () => {
  const label = (over: object = {}) => ({ found: true, name: 'Oats', serving: '1/2 cup (40 g)', calories: 150, protein: 5, carbs: 27, fat: 3, fiber: 4, sugar: 1, sodium: 0, ...over })
  const item = (over: object = {}) => ({ name: 'Toast', grams: 30, calories: 80, protein: 3, carbs: 15, fat: 1, fiber: 1, sugar: 1, sodium: 140, ...over })
  // A 200 whose body is `raw` text, as sent.
  const rawAnswer = (raw: string) => vi.stubGlobal('fetch', async () => new Response(raw, { status: 200 }))

  it.each([
    ['an HTML page', '<html>Bad gateway</html>'],
    ['an empty body', ''],
    ['JSON with no content', '{"stop_reason":"end_turn"}'],
    ['content that is not a list', '{"content":"hello","stop_reason":"end_turn"}'],
    ['null', 'null'],
  ])('a 200 with %s is unreadable, not a crash', async (_, raw) => {
    rawAnswer(raw)
    await expect(scanLabel(photo)).rejects.toThrow("Couldn't read that photo. Try again.")
    await expect(aiSearchFoods('oats')).rejects.toThrow("Couldn't read that. Try again.")
  })

  it.each([
    ['text that is not JSON', [{ type: 'text', text: 'Sure! The label says 150 calories.' }]],
    ['JSON split across blocks, cut', [{ type: 'text', text: '{"found": true,' }, { type: 'text', text: '"name": "Oats"' }]],
    ['a JSON array', [{ type: 'text', text: '[1,2,3]' }]],
    ['no blocks', []],
    ['a missing field', [{ type: 'text', text: JSON.stringify({ found: true, name: 'Oats', serving: '', calories: 1 }) }]],
  ])('a label answer with %s is unreadable', async (_, content) => {
    anthropic([200, { content, stop_reason: 'end_turn' }])
    await expect(scanLabel(photo)).rejects.toThrow("Couldn't read that photo. Try again.")
  })

  it.each([
    ['negative calories', { calories: -150 }],
    ['calories as text', { calories: '150' }],
    ['calories no serving could have', { calories: 50_000 }],
    ['1e400 grams of fat (Infinity)', { fat: 'INF' }],
    ['null protein', { protein: null }],
    ['a sodium of text', { sodium: 'lots' }],
    ['a name that is not text', { name: 42 }],
    ['a serving that is not text', { serving: null }],
  ])('a label with %s is not shown', async (_, over) => {
    const body = JSON.stringify(label(over)).replace('"INF"', '1e400')
    anthropic([200, { content: [{ type: 'text', text: body }], stop_reason: 'end_turn' }])
    await expect(scanLabel(photo)).rejects.toThrow("Couldn't read that photo. Try again.")
  })

  it('keeps an unknown fiber, sugar or sodium unknown, and cuts over-long text to what a log entry holds', async () => {
    anthropic(answer(label({ name: `  ${'O'.repeat(300)}`, serving: 's'.repeat(300), fiber: null, sugar: null, sodium: null })))
    const food = await scanLabel(photo)
    expect([food.name.length, food.serving.length]).toEqual([200, 100])
    expect([food.fiber, food.sugar, food.sodium]).toEqual([null, null, null])
  })

  it('drops meal items with impossible numbers, keeping the good ones', async () => {
    anthropic(answer({ items: [
      item(),
      item({ name: 'Ghost', calories: -1 }),
      item({ name: 'Mountain', grams: 1e9 }),
      item({ name: 'Bucket', calories: 6000 }),
      item({ name: 'Typo', protein: 'ten' }),
      item({ name: null }),
      item({ name: 'Weightless', grams: -5 }),
    ] }))
    expect((await scanMeal(photo)).map((f) => f.name)).toEqual(['Toast'])
    anthropic(answer({ items: [null, 7, item()] })) // regression: a null item threw a TypeError
    expect((await scanMeal(photo)).map((f) => f.name)).toEqual(['Toast'])
    anthropic(reported([null, searchFood()]))
    expect((await aiSearchFoods('big mac')).map((f) => f.name)).toEqual(['Big Mac'])
    anthropic(answer({ items: 'toast' }))
    await expect(describeMeal('toast')).rejects.toThrow("Couldn't pick out any food in that.")
  })

  it('a search report with foods that are not a list, or wrong types, finds nothing', async () => {
    anthropic([200, { content: [{ type: 'tool_use', id: 't', name: 'report_foods', input: { foods: 'big mac' } }], stop_reason: 'end_turn' }])
    await expect(aiSearchFoods('big mac')).rejects.toThrow("Couldn't find that food.")
    anthropic(reported([searchFood({ brand: 7 }), searchFood({ source: null }), searchFood({ grams: '219' }), searchFood({ calories: Number.NaN })]))
    await expect(aiSearchFoods('big mac')).rejects.toThrow("Couldn't find that food.")
  })

  it('a report from another tool, or a refusal after a search, is not taken', async () => {
    anthropic([200, { content: [{ type: 'tool_use', id: 't', name: 'web_search', input: { foods: [searchFood()] } }], stop_reason: 'tool_use' }])
    await expect(aiSearchFoods('big mac')).rejects.toThrow("Couldn't read that. Try again.")
    anthropic([200, { content: [{ type: 'tool_use', id: 't', name: 'report_foods', input: { foods: [searchFood()] } }], stop_reason: 'refusal' }])
    await expect(aiSearchFoods('big mac')).rejects.toThrow("Couldn't read that. Try again, or add it another way.")
  })

  it('takes the last report when Claude reports twice', async () => {
    anthropic([200, { content: [
      { type: 'tool_use', id: 't1', name: 'report_foods', input: { foods: [searchFood({ name: 'First' })] } },
      { type: 'tool_use', id: 't2', name: 'report_foods', input: { foods: [searchFood({ name: 'Second' })] } },
    ], stop_reason: 'end_turn' }])
    expect((await aiSearchFoods('big mac')).map((f) => f.name)).toEqual(['Second'])
  })

  it('resumes a paused turn at most twice, whichever feature asked', async () => {
    const sent = anthropic([200, { content: [], stop_reason: 'pause_turn' }])
    await expect(aiSearchFoods('oats')).rejects.toThrow("Couldn't read that.")
    expect(sent).toHaveLength(3) // the first try and two resumes
    const label = anthropic([200, { content: [{ type: 'text', text: JSON.stringify({ found: true, name: 'x', serving: '', calories: 1, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0 }) }], stop_reason: 'pause_turn' }])
    await expect(scanLabel(photo)).resolves.toMatchObject({ calories: 1 })
    expect(label).toHaveLength(3)
  })

  it('cuts a long description and search before sending them', async () => {
    const sent = anthropic(answer({ items: [item()] }), reported([searchFood()]))
    await describeMeal('toast '.repeat(500))
    await aiSearchFoods('big mac '.repeat(50))
    expect(sent[0].body.messages[0].content[0].text.length).toBe(1000)
    expect(sent[1].body.messages[0].content[0].text.length).toBeLessThanOrEqual(100)
  })
})

describe('when Anthropic is slow, down, or out of reach', () => {
  it('a 500 is tried twice more, then says Claude is busy', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    const sent = anthropic([500, { type: 'error', error: { type: 'api_error', message: 'Internal' } }])
    const asked = scanLabel(photo).catch((e) => e)
    await vi.advanceTimersByTimeAsync(2000)
    expect(await asked).toMatchObject({ status: 500, message: 'Claude is busy right now. Try again in a minute.' })
    expect(sent).toHaveLength(3)
    vi.useRealTimers()
  })

  it('waits at most 5 s however long a 429 asks, and an odd retry-after counts as 1 s', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    const waits = ['3600', 'soon']
    let calls = 0
    vi.stubGlobal('fetch', async () => {
      calls++
      return calls <= 2 ? new Response('{}', { status: 429, headers: { 'retry-after': waits[calls - 1] } }) : new Response(JSON.stringify(answer({ items: [{ name: 'Toast', grams: 30, calories: 80, protein: 3, carbs: 15, fat: 1, fiber: 1, sugar: 1, sodium: 140 }] })[1]))
    })
    const asked = describeMeal('toast')
    await vi.advanceTimersByTimeAsync(4999)
    expect(calls).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(calls).toBe(2)
    await vi.advanceTimersByTimeAsync(1000)
    expect((await asked).map((f) => f.name)).toEqual(['Toast'])
    vi.useRealTimers()
  })

  it('a 401 is not tried again', async () => {
    const sent = anthropic([401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }])
    await expect(scanLabel(photo)).rejects.toMatchObject({ status: 401 })
    expect(sent).toHaveLength(1)
  })

  it('an error answer that is not JSON still reads well', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html>Bad Request</html>', { status: 400 }))
    await expect(scanLabel(photo)).rejects.toMatchObject({ status: 400, message: "Couldn't read that. Try again, or add it another way." })
  })

  it('gives up after a minute with no answer, without trying again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    let calls = 0
    vi.stubGlobal('fetch', (_: string, init: RequestInit) => {
      calls++
      return new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason)))
    })
    const asked = scanLabel(photo).catch((e) => e)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(await asked).toMatchObject({ status: 0, message: 'This is taking too long. Check your internet connection and try again.' })
    expect(calls).toBe(1)
    vi.useRealTimers()
  })

  // Regression: any failure reading the answer's body was taken for an answer that isn't JSON.
  it('times out, or loses the connection, while the answer comes in: says so, not that it was unreadable', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    try {
      // As fetch does: the body stops with the signal's reason when the request is aborted.
      vi.stubGlobal('fetch', async (_: string, init: RequestInit) =>
        new Response(new ReadableStream({ start: (body) => init.signal!.addEventListener('abort', () => body.error(init.signal!.reason)) }), { status: 200 }))
      const asked = scanLabel(photo).catch((e) => e)
      await vi.advanceTimersByTimeAsync(60_000)
      expect(await asked).toMatchObject({ status: 0, message: 'This is taking too long. Check your internet connection and try again.' })
    } finally {
      vi.useRealTimers()
    }
    vi.stubGlobal('fetch', async () => new Response(new ReadableStream({ start: (body) => body.error(new TypeError('Load failed')) }), { status: 200 }))
    await expect(scanLabel(photo)).rejects.toMatchObject({ status: 0, message: 'AI needs the internet. Quick Add works offline.' })
  })

  it('a key check without internet, or with Anthropic down, says so', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Load failed')))
    await expect(checkClaudeKey('sk-ant-x')).rejects.toMatchObject({ status: 0, message: 'AI needs the internet. Quick Add works offline.' })
    anthropic([529, { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }])
    await expect(checkClaudeKey('sk-ant-x')).rejects.toMatchObject({ status: 529, message: expect.stringContaining("Couldn't reach Anthropic") })
  })
})
