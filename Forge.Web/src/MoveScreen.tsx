import { useEffect, useState } from 'react'
import App from './App'
import { plainButton, primaryButton } from './components'
import { movePending, moveToPhone } from './moveToPhone'

const screen = 'mx-auto max-w-md space-y-4 p-6 pt-[calc(env(safe-area-inset-top)+3rem)] text-ink'

/**
 * The first launch after Forge moved onto the phone brings your data over from the old server before the app opens
 * (moveToPhone.ts). Without a connection you can try again, or use Forge now and it tries again next launch.
 */
export default function MoveThenApp() {
  const [state, setState] = useState<'moving' | 'failed' | 'done'>(movePending() ? 'moving' : 'done')
  useEffect(() => {
    if (state === 'moving') moveToPhone().then(() => setState('done'), () => setState('failed'))
  }, [state])

  if (state === 'done') return <App />
  return (
    <div className={screen}>
      <h1 className="text-[22px] font-bold">{state === 'moving' ? 'Bringing your data over…' : "Couldn't bring your data over"}</h1>
      <p>
        Forge now keeps everything on this phone. This one time, it copies what you logged from Forge's server
        {state === 'moving' ? '.' : ', which needs the internet. Connect and try again.'}
      </p>
      {state === 'failed' && (
        <>
          <button onClick={() => setState('moving')} className={primaryButton}>
            Try Again
          </button>
          <button onClick={() => setState('done')} className={`w-full ${plainButton}`}>
            Use Forge for Now (it tries again next launch)
          </button>
        </>
      )}
    </div>
  )
}
