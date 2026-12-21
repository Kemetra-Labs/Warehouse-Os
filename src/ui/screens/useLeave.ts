import { useNavigate } from 'react-router'

/** React Router keeps the position in the history stack in `history.state.idx`. */
function historyIndex(): number {
  const state = window.history.state as { readonly idx?: unknown } | null
  return typeof state?.idx === 'number' ? state.idx : 0
}

/**
 * How the ✕ of a task screen leaves. A document opened to be read (already posted) goes back to
 * where it was opened from (a filtered movements list stays as it was); a document being worked
 * on, or one opened with no history behind it, goes home.
 */
export function useLeave(openedPosted: boolean): () => void {
  const navigate = useNavigate()
  return () => {
    if (openedPosted && historyIndex() > 0) void navigate(-1)
    else void navigate('/')
  }
}
