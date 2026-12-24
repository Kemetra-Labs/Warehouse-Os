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
/** What training keeps in the tab is under this, apart from everything else. */
const DATA_PREFIX = 'warehouse.training.data:'

/** `ask`: training was left open by a page that is gone, so the person says which one this is. */
export type Mode = 'real' | 'training' | 'ask'

function readMode(): Mode {
  try {
    if (sessionStorage.getItem(SESSION_KEY) !== null) return 'training'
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
  const session = sessionStorage.getItem(SESSION_KEY)
  // Its page still holds it open: the browser deletes it once that page is gone.
  if (session !== null) indexedDB.deleteDatabase(trainingOutbox(session))
  tabStorage().clear()
}

/** A fresh made-up store. False when the browser keeps nothing for a tab: training cannot run. */
export function startTraining(load: () => void = reopen): boolean {
  try {
    wipe()
    sessionStorage.setItem(SESSION_KEY, crypto.randomUUID())
    localStorage.setItem(LEFT_OPEN_KEY, '1')
  } catch {
    return false
  }
  load()
  return true
}

/** Back to the real store. What was done in training is gone. */
export function leaveTraining(load: () => void = reopen): void {
  wipe()
  sessionStorage.removeItem(SESSION_KEY)
  localStorage.removeItem(LEFT_OPEN_KEY)
  load()
}
