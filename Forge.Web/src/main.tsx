import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { plainButton, primaryButton } from './components'
import { CONTACT_EMAIL } from './legal'
import { openStore } from './store'
import './index.css'

const root = createRoot(document.getElementById('root')!)

// Your data is read from the phone before anything shows, so every page opens with it.
openStore().then(
  () =>
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    ),
  // It couldn't be read. Nothing here may lead anyone to delete the app: that would delete what they've logged.
  (error: Error) =>
    root.render(
      <main className="mx-auto max-w-xl space-y-4 px-4 pt-[calc(env(safe-area-inset-top)+3rem)] text-center">
        <h1 className="text-[28px] font-bold">Forge couldn't open</h1>
        <p className="text-muted">{error.message}</p>
        <p className="text-muted">Your data is still on this phone.</p>
        <button onClick={() => location.reload()} className={primaryButton}>
          Try Again
        </button>
        <p className="text-muted">
          If it still won't open, write to{' '}
          <a href={`mailto:${CONTACT_EMAIL}`} className={plainButton}>
            {CONTACT_EMAIL}
          </a>
        </p>
      </main>,
    ),
)
