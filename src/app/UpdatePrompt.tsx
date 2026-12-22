import { useRegisterSW } from 'virtual:pwa-register/react'
import { useState } from 'react'
import { UpdateSnackbar } from './UpdateSnackbar'

/**
 * A snackbar when a new version is ready, above the navigation so it never covers it. It never
 * reloads on its own (research R9): a receipt being counted is not cut off.
 */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW()

  // "بعدين" puts it away until the app is opened again: a waiting version loads then by itself.
  const [later, setLater] = useState(false)

  if (!needRefresh || later) return null
  return (
    <UpdateSnackbar
      onReload={() => void updateServiceWorker(true)}
      onLater={() => setLater(true)}
    />
  )
}
