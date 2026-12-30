import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ensureTablesLoaded } from './data/tables.ts'
import { requestPersistence } from './pwa/storage.ts'
import { watchForUpdates } from './pwa/updates.ts'
import { reloadWhenFilesAreStale } from './staleVersion.ts'
import { resetViewportAfterKeyboard } from './keyboardReset.ts'
import { selectNumbersOnFocus } from './selectNumbers.ts'

// A page left open across an update reloads into the new version when it needs a file that's gone.
reloadWhenFilesAreStale()

// iOS 26 can leave the page shifted after the keyboard closes; put it back.
resetViewportAfterKeyboard()

// Opening a number box selects its number, so typing replaces it.
selectNumbersOnFocus()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Bundled food tables go into IndexedDB on first launch (and again when they are updated).
ensureTablesLoaded().catch((error: unknown) => console.error('Could not load the food tables', error))

// Works offline, and switches to a new version when one is published. Only the built app has the
// service worker file.
if (import.meta.env.PROD) window.addEventListener('load', () => watchForUpdates())

// Ask the browser to keep the data. On iPhone this is granted to Home Screen apps.
void requestPersistence()
