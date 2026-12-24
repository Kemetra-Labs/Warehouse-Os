/**
 * Training mode: the whole app over a made-up store, held in this browser tab alone.
 *
 * The mode is read once, when the page loads, and is changed only by loading the page again. So a
 * page is one or the other for its whole life, and nothing of the real store is ever opened by a
 * page in training. No imports here: everything that keeps data asks this module first.
 */
const SESSION_KEY = 'warehouse.training.on'
/** On the device: training was opened and not left. The tab can be gone without a word on a phone. */
const LEFT_OPEN_KEY = 'warehouse.training.leftOpen'
/** In the tab: the person said this one is the real store, while training is open somewhere. */
const REAL_KEY = 'warehouse.training.real'
/** What training keeps in the tab is under this, apart from everything else. */
const DATA_PREFIX = 'warehouse.training.data:'

/** `ask`: training was left open by a page that is gone, so the person says which one this is. */
export type Mode = 'real' | 'training' | 'ask'

function readMode(): Mode {
  try {
    if (sessionStorage.getItem(SESSION_KEY) !== null) return 'training'
    if (sessionStorage.getItem(REAL_KEY) !== null) return 'real'
    return localStorage.getItem(LEFT_OPEN_KEY) === null ? 'real' : 'ask'
  } catch {
    // Without storage training cannot have been opened.
    return 'real'
  }
}

/** On everything that leaves the app from training: paper, files, messages. */
export const PAPER_MARK = 'تدريب - مش مستند رسمي'

const mode = readMode()

export const currentMode = (): Mode => mode
export const isTraining = (): boolean => mode === 'training'

/** The tab's own storage under the training prefix, in the shape of a `Storage`. */
function tabStorage(): Storage {
  const keys = (): string[] =>
    Object.keys(sessionStorage)
      .filter((k) => k.startsWith(DATA_PREFIX))
      .map((k) => k.slice(DATA_PREFIX.length))
  return {
    get length() {
      return keys().length
    },
    key: (i) => keys()[i] ?? null,
    getItem: (k) => sessionStorage.getItem(DATA_PREFIX + k),
    setItem: (k, v) => sessionStorage.setItem(DATA_PREFIX + k, v),
    removeItem: (k) => sessionStorage.removeItem(DATA_PREFIX + k),
    clear: () => keys().forEach((k) => sessionStorage.removeItem(DATA_PREFIX + k)),
  }
}

/**
 * Where this device keeps what is its own (a held edit, the counted lines). In training it is the
 * tab, never what the real store keeps. Null when the browser blocks storage.
 */
export function deviceStorage(): Storage | null {
  try {
    return isTraining() ? tabStorage() : localStorage
  } catch {
    return null
  }
}

/** A message for a company, sent by mistake or not, says it is no real order. */
export const markMessage = (text: string): string =>
  isTraining() ? `*رسالة تدريب، مش طلب حقيقي*\n\n${text}` : text

const reopen = (): void => window.location.assign('/')

const OUTBOX = 'warehouse-outbox'
const trainingOutbox = (session: string): string => `${OUTBOX}-training-${session}`

/** What waits in the real outbox is never seen, or sent, by a page in training. */
export const outboxName = (): string =>
  isTraining() ? trainingOutbox(sessionStorage.getItem(SESSION_KEY) ?? '') : OUTBOX

/** Forgets everything of the training that was. */
function wipe(): void {
  // This tab's, and the one of a page that was closed in training. A page that still holds its
  // outbox keeps it: the browser deletes it once that page is gone.
  for (const session of [
    sessionStorage.getItem(SESSION_KEY),
    localStorage.getItem(LEFT_OPEN_KEY),
  ]) {
    if (session !== null) indexedDB.deleteDatabase(trainingOutbox(session))
  }
  tabStorage().clear()
}

function clearMarks(): void {
  try {
    sessionStorage.removeItem(SESSION_KEY)
    localStorage.removeItem(LEFT_OPEN_KEY)
  } catch {
    // Blocked: nothing was written.
  }
}

/** A fresh made-up store. False when the browser keeps nothing for a tab: training cannot run. */
export function startTraining(load: () => void = reopen): boolean {
  try {
    wipe()
    const session = crypto.randomUUID()
    localStorage.setItem(LEFT_OPEN_KEY, session)
    sessionStorage.setItem(SESSION_KEY, session)
    sessionStorage.removeItem(REAL_KEY)
  } catch {
    // Half a start would open training on the next reload, in the middle of real work.
    clearMarks()
    return false
  }
  load()
  return true
}

/** Back to the real store. What was done in training is gone. */
export function leaveTraining(load: () => void = reopen): void {
  wipe()
  clearMarks()
  sessionStorage.setItem(REAL_KEY, '1')
  load()
}

/** Another tab can have cleared the note while this one goes on in training. */
function noteOpen(): void {
  try {
    const session = sessionStorage.getItem(SESSION_KEY)
    if (session !== null) localStorage.setItem(LEFT_OPEN_KEY, session)
  } catch {
    // Without it the next start does not ask.
  }
}

/**
 * Holds the page to its tab. The way back can bring a page alive from before the mode was changed:
 * a real one in a tab that is in training would take practice as real, so it is loaded again. And
 * a page in training leaves its note whenever it can be the last time it is seen.
 */
export function keepToMode(reload: () => void = () => window.location.reload()): void {
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return
    const now = readMode()
    if ((now === 'training') !== isTraining() || (mode === 'ask' && now !== 'ask')) reload()
  })
  if (!isTraining()) return
  noteOpen()
  window.addEventListener('pagehide', noteOpen)
  document.addEventListener('visibilitychange', noteOpen)
}
