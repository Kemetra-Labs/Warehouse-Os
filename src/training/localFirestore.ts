/**
 * The part of Firestore this app uses, over a made-up store in the tab. Nothing here reaches the
 * network, or the copy of the real store on the device. `src/data/firestore.ts` picks this one in
 * training, so the screens and everything under them run as they are.
 *
 * It answers as a server that is always there, and refuses what the security rules refuse of the
 * journal: an entry is created once, a posted document has no draft.
 */
import { Timestamp } from 'firebase/firestore'
import { deviceStorage } from './mode'
import { seedDocs } from './seed'

export type Data = Readonly<Record<string, unknown>>

interface Ref {
  readonly id: string
  readonly path: string
}
interface Collection {
  readonly path: string
  readonly filters: readonly Filter[]
}
interface Filter {
  readonly field: string
  readonly value: unknown
}
type Op =
  | { readonly kind: 'set'; readonly ref: Ref; readonly data: Data; readonly merge: boolean }
  | {
      readonly kind: 'update'
      readonly ref: Ref
      readonly fields: readonly (readonly [readonly string[], unknown])[]
    }
  | { readonly kind: 'delete'; readonly ref: Ref }

const ANSWERED = { hasPendingWrites: false, fromCache: false }

// ---------- values written ----------

class ServerTime {}
class Union {
  constructor(readonly values: readonly unknown[]) {}
}
export class FieldPath {
  readonly segments: readonly string[]
  constructor(...segments: string[]) {
    this.segments = segments
  }
}

export const serverTimestamp = (): unknown => new ServerTime()
export const arrayUnion = (...values: unknown[]): unknown => new Union(values)

const isPlain = (v: unknown): v is Data =>
  typeof v === 'object' && v !== null && Object.getPrototypeOf(v) === Object.prototype

const isSame = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/** A value as it is stored, given the one that is there. */
function stored(value: unknown, before: unknown, now: Timestamp): unknown {
  if (value instanceof ServerTime) return now
  if (value instanceof Date) return Timestamp.fromDate(value)
  if (value instanceof Union) {
    const held: unknown[] = Array.isArray(before) ? [...(before as unknown[])] : []
    for (const v of value.values) if (!held.some((h) => isSame(h, v))) held.push(v)
    return held
  }
  if (Array.isArray(value)) return value.map((v) => stored(v, undefined, now))
  if (isPlain(value)) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, stored(v, undefined, now)]))
  }
  return value
}

function merged(before: unknown, change: Data, now: Timestamp): Data {
  const out: Record<string, unknown> = isPlain(before) ? { ...before } : {}
  for (const [k, v] of Object.entries(change)) {
    out[k] = isPlain(v) ? merged(out[k], v, now) : stored(v, out[k], now)
  }
  return out
}

function withField(before: unknown, path: readonly string[], value: unknown, now: Timestamp): Data {
  const [first = '', ...rest] = path
  const held: Data = isPlain(before) ? before : {}
  const next =
    rest.length === 0 ? stored(value, held[first], now) : withField(held[first], rest, value, now)
  return { ...held, [first]: next }
}

// ---------- the store ----------

/** Large pictures. A tab may keep some 5 MB, and the documents come first. */
const PICTURE = /^(photoFiles|invoiceFiles|signedFiles)\//
const DOC = 'doc:'
const SEEDED = 'seeded'

/** A Timestamp has a JSON shape of its own that would not read back as one. */
const toKept = (v: unknown): unknown =>
  v instanceof Timestamp
    ? { $at: v.toMillis() }
    : Array.isArray(v)
      ? v.map(toKept)
      : isPlain(v)
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toKept(x)]))
        : v

const fromKept = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(fromKept)
  if (!isPlain(v)) return v
  if (typeof v.$at === 'number') return Timestamp.fromMillis(v.$at)
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fromKept(x)]))
}

/** Kept in the tab, so a reload goes on where it was. What a full tab cannot take lasts until then. */
function keep(path: string, data: Data | null): void {
  const tab = deviceStorage()
  tab?.removeItem(DOC + path)
  if (!tab || !data) return
  const text = JSON.stringify(toKept(data))
  const put = (): boolean => {
    try {
      tab.setItem(DOC + path, text)
      return true
    } catch {
      return false
    }
  }
  if (put() || PICTURE.test(path)) return
  // Full: the pictures make room for a document.
  const keys = Array.from({ length: tab.length }, (_, i) => tab.key(i) ?? '')
  for (const key of keys) if (PICTURE.test(key.slice(DOC.length))) tab.removeItem(key)
  put()
}

function open(): Map<string, Data> {
  const tab = deviceStorage()
  const held = new Map<string, Data>()
  if (tab && tab.getItem(SEEDED) !== null) {
    for (let i = 0; i < tab.length; i += 1) {
      const key = tab.key(i)
      if (!key?.startsWith(DOC)) continue
      held.set(key.slice(DOC.length), fromKept(JSON.parse(tab.getItem(key) ?? '{}')) as Data)
    }
    return held
  }
  for (const [path, data] of seedDocs(new Date())) {
    const doc = stored(data, undefined, Timestamp.now()) as Data
    held.set(path, doc)
    keep(path, doc)
  }
  try {
    tab?.setItem(SEEDED, '1')
  } catch {
    // As above.
  }
  return held
}

let docs: Map<string, Data> | null = null
const store = (): Map<string, Data> => (docs ??= open())

let lastMs = 0
/** The posting time orders the ledger: no two writes share one. */
function tick(): Timestamp {
  lastMs = Math.max(Date.now(), lastMs + 1)
  return Timestamp.fromMillis(lastMs)
}

const fail = (code: string): Error =>
  Object.assign(new Error(`training: ${code}`), { code, name: 'FirebaseError' })

/** What the rules refuse that a screen can run into. They read the store as it was before. */
function refused(op: Op): boolean {
  const held = store()
  const [name = '', id = ''] = op.ref.path.split('/')
  const before = held.get(op.ref.path)
  const creates = op.kind === 'set' && before === undefined
  switch (name) {
    case 'entries':
      return !creates || (id.startsWith('cancel-') && !held.has(`entries/${id.slice(7)}`))
    case 'drafts':
      return op.kind !== 'delete' && held.has(`entries/${id}`)
    case 'settlements':
      return op.kind !== 'delete' && !creates
    case 'invoicePages':
    case 'invoiceFiles':
      // The photos of a cancelled receipt stay.
      return op.kind === 'delete'
        ? held.has(`entries/cancel-${String(before?.receiptId)}`)
        : !creates
    case 'signedPages':
    case 'signedFiles':
      return op.kind !== 'delete' && !creates
    case 'items':
      return op.kind === 'delete'
    default:
      return false
  }
}

const listeners = new Set<{ readonly path: string; readonly tell: () => void }>()

/** All of them or none, then every listener hears before the writer does, as with Firestore. */
async function commit(ops: readonly Op[]): Promise<void> {
  await Promise.resolve()
  const held = store()
  if (ops.some((op) => op.kind === 'update' && !held.has(op.ref.path))) throw fail('not-found')
  if (ops.some(refused)) throw fail('permission-denied')
  const now = tick()
  for (const op of ops) {
    const { path } = op.ref
    if (op.kind === 'delete') {
      held.delete(path)
      keep(path, null)
      continue
    }
    const before = held.get(path)
    const next =
      op.kind === 'update'
        ? op.fields.reduce<Data>((d, [at, v]) => withField(d, at, v, now), before ?? {})
        : op.merge
          ? merged(before, op.data, now)
          : (stored(op.data, undefined, now) as Data)
    held.set(path, next)
    keep(path, next)
  }
  const changed = ops.map((op) => op.ref.path)
  for (const l of [...listeners]) {
    if (changed.some((p) => p === l.path || p.startsWith(`${l.path}/`))) l.tell()
  }
}

// ---------- references and reads ----------

/** Stands where the Firestore instance does. Firestore's own functions do not take it. */
export const trainingDb = { training: true } as const

const refOf = (path: string): Ref => ({ path, id: path.slice(path.indexOf('/') + 1) })

export const doc = (_db: unknown, name: string, id: string): Ref => refOf(`${name}/${id}`)
export const collection = (_db: unknown, name: string): Collection => ({ path: name, filters: [] })
export const where = (field: string, op: string, value: unknown): Filter => {
  if (op !== '==') throw new Error(`training: no "${op}" filter`)
  return { field, value }
}
export const query = (from: Collection, ...filters: readonly Filter[]): Collection => ({
  path: from.path,
  filters: [...from.filters, ...filters],
})

function snapOf(ref: Ref) {
  const data = store().get(ref.path)
  return {
    id: ref.id,
    ref,
    exists: () => data !== undefined,
    data: () => data,
    metadata: ANSWERED,
  }
}

function snapsOf({ path, filters }: Collection) {
  const found = [...store()]
    .filter(([p, d]) => p.startsWith(`${path}/`) && filters.every((f) => d[f.field] === f.value))
    .map(([p]) => snapOf(refOf(p)))
    .sort((a, b) => (a.id < b.id ? -1 : 1))
  return { docs: found, empty: found.length === 0, size: found.length, metadata: ANSWERED }
}

export const getDoc = async (ref: Ref) => Promise.resolve(snapOf(ref))
export const getDocFromServer = getDoc
export const getDocs = async (from: Collection) => Promise.resolve(snapsOf(from))
export const getDocsFromCache = getDocs
export const getDocsFromServer = getDocs

export function onSnapshot(
  target: Ref | Collection,
  _options: unknown,
  next: (snap: unknown) => void,
): () => void {
  const tell = (): void => next('filters' in target ? snapsOf(target) : snapOf(target))
  const listener = { path: target.path, tell }
  listeners.add(listener)
  queueMicrotask(() => {
    if (listeners.has(listener)) tell()
  })
  return () => void listeners.delete(listener)
}

// ---------- writes ----------

const setOp = (ref: Ref, data: Data, options?: { readonly merge?: boolean }): Op => ({
  kind: 'set',
  ref,
  data,
  merge: options?.merge === true,
})

/** `update(ref, {…})` or `update(ref, path, value, path, value, …)`. */
function updateOp(ref: Ref, first: Data | FieldPath | string, ...rest: readonly unknown[]): Op {
  const at = (p: unknown): readonly string[] =>
    p instanceof FieldPath ? p.segments : String(p).split('.')
  if (isPlain(first)) {
    return { kind: 'update', ref, fields: Object.entries(first).map(([k, v]) => [at(k), v]) }
  }
  const flat = [first, ...rest]
  const fields = flat.flatMap((p, i) => (i % 2 === 0 ? [[at(p), flat[i + 1]] as const] : []))
  return { kind: 'update', ref, fields }
}

export const setDoc = (...args: Parameters<typeof setOp>): Promise<void> => commit([setOp(...args)])
export const updateDoc = (...args: Parameters<typeof updateOp>): Promise<void> =>
  commit([updateOp(...args)])
export const deleteDoc = (ref: Ref): Promise<void> => commit([{ kind: 'delete', ref }])

function collect() {
  const ops: Op[] = []
  return {
    ops,
    set: (...args: Parameters<typeof setOp>) => void ops.push(setOp(...args)),
    update: (...args: Parameters<typeof updateOp>) => void ops.push(updateOp(...args)),
    delete: (ref: Ref) => void ops.push({ kind: 'delete', ref }),
  }
}

export function writeBatch(_db: unknown) {
  const { ops, ...writes } = collect()
  return { ...writes, commit: () => commit(ops) }
}

/** One person in one tab: nothing else writes between its reads and its writes. */
export async function runTransaction<T>(
  _db: unknown,
  run: (tx: Omit<ReturnType<typeof collect>, 'ops'> & { get: typeof getDoc }) => Promise<T>,
): Promise<T> {
  const { ops, ...writes } = collect()
  const result = await run({ ...writes, get: getDoc })
  if (ops.length > 0) await commit(ops)
  return result
}
