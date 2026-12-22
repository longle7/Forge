import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

// Safari parses a regex lookbehind only from iOS 16.4, and Forge runs on iOS 15: there one in any file the app ships is
// a syntax error that stops its whole chunk (a page) from loading. labelParse.ts's matches() does a lookbehind's job.
it('ships no regex lookbehind', () => {
  const src = fileURLToPath(new URL('.', import.meta.url))
  const shipped = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((file) => /\.tsx?$/.test(file) && !/\.test\.|\.testutil\./.test(file))
  expect(shipped.length).toBeGreaterThan(20)
  expect(shipped.filter((file) => /\(\?<[!=]/.test(readFileSync(join(src, file), 'utf8')))).toEqual([])
})
