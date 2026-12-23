import { useState } from 'react'
import { useNavigationType } from 'react-router'

export interface DocId {
  /** The document on the screen: the one in the address, or the one started here. */
  readonly docId: string
  /** Started here: the editor holds it, so it is never read back from the store. */
  readonly isNew: boolean
  /** Starts another new document, when the address has none already. */
  readonly renew: () => void
}

/**
 * The document of a task route with an optional id. A new one gets its id here; once it is saved
 * the address takes that id (so a reload opens the same draft), and the editor stays as it is.
 * Another document in between ends that: coming back to the first one reads it from the store.
 * `fresh` tells one new document from the next when neither has an id in the address.
 */
export function useDocId(id: string | undefined, fresh = 0): DocId {
  const back = useNavigationType() === 'POP'
  const [newId, setNewId] = useState(() => crypto.randomUUID())
  const [shown, setShown] = useState({ id, fresh })
  if (shown.id !== id || shown.fresh !== fresh) {
    setShown({ id, fresh })
    // Back from the review to an entry made before the first save is still the same document.
    const same = id === undefined ? back && shown.id === newId : id === newId
    if (!same) setNewId(crypto.randomUUID())
  }
  return {
    docId: id ?? newId,
    isNew: id === undefined || id === newId,
    renew: () => setNewId(crypto.randomUUID()),
  }
}
