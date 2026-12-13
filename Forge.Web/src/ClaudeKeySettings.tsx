import { useEffect, useState } from 'react'
import { ApiError } from './api'
import { checkClaudeKey } from './claude'
import { getKey, removeKey, saveKey } from './claudeKey'
import { field, Group, Notice, plainButton, tintedButton } from './components'
import { useAction } from './usePolling'

/**
 * Settings → Claude API key: your own Anthropic key for the AI features (Scan a Label, Snap a Meal, Say a Meal, Search
 * with AI), checked with Anthropic before it's saved on this device. It's sent only to Anthropic, with each AI request.
 * Only its last 4 characters show once saved.
 */
export function ClaudeKeySettings() {
  const [ending, setEnding] = useState<string>() // the saved key's last 4; '' when none is saved
  const [draft, setDraft] = useState('')
  const { busy, error, run } = useAction()
  useEffect(() => {
    getKey().then((key) => setEnding(key?.slice(-4) ?? ''), () => setEnding(''))
  }, [])

  const save = () =>
    run(async () => {
      const key = draft.trim()
      await checkClaudeKey(key).catch((e) => {
        throw e instanceof ApiError && e.status === 401 ? new Error("Anthropic didn't accept that key. Check that you copied all of it.") : e
      })
      await saveKey(key)
      setEnding(key.slice(-4))
      setDraft('')
    })
  const remove = () =>
    run(async () => {
      await removeKey()
      setEnding('')
    })

  return (
    <Group
      title="Claude API key"
      footer={
        <>
          AI use is billed to your own Anthropic account; set a monthly spend limit there. Your key stays on this device.{' '}
          <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer" className="text-coral-ink underline">
            Get a key
          </a>
        </>
      }
    >
      <div className="space-y-2 p-4">
        {ending && <p className="text-[15px] text-muted">Saved · ends in {ending}</p>}
        <input
          type="password"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={200}
          placeholder={ending ? 'Paste a new key to replace it' : 'sk-ant-…'}
          aria-label="Claude API key"
          className={field}
        />
        <button onClick={save} disabled={busy || !draft.trim()} className={`w-full ${tintedButton}`}>
          {busy ? 'Checking…' : 'Save'}
        </button>
        {ending && (
          <button onClick={remove} disabled={busy} className={`-ml-1 ${plainButton}`}>
            Remove Key
          </button>
        )}
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </Group>
  )
}
