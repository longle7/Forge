import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { moveToPhone } from './moveToPhone'
import { openStore } from './store'
import './index.css'

const root = createRoot(document.getElementById('root')!)

// Your data is read from the phone before anything shows, so every page opens with it.
openStore().then(
  () => {
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    )
    moveToPhone().catch(() => {}) // no connection: next launch
  },
  (error: Error) => root.render(<p className="p-6 pt-[calc(env(safe-area-inset-top)+1.5rem)] text-ink">{error.message} Please contact support.</p>),
)
