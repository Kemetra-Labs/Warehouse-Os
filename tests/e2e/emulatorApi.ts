import { expect, type APIRequestContext, type Page } from '@playwright/test'

/**
 * Talks to the local Firebase emulators over REST, as the emulator's admin (`Bearer owner`
 * skips the security rules). Used by the emulator-gated E2E tests to seed data and to read back
 * what the app wrote. Nothing here ships in the app.
 */
const FIRESTORE = 'http://localhost:8081'
const AUTH = 'http://localhost:9099'
const ADMIN = { Authorization: 'Bearer owner' }

/** Must match `.env.e2e`, which the app under test is started with. */
const PROJECT = 'warehouse-os-dev'
const API_KEY = 'e2e-key'

/**
 * Whether the emulators are up: `npm run test:e2e:full` starts them (the Firebase CLI then sets
 * the host variable). E2E_EMULATORS=1 says so for emulators started by hand.
 */
export const EMULATORS =
  process.env.E2E_EMULATORS === '1' || process.env.FIREBASE_AUTH_EMULATOR_HOST !== undefined
export const NEEDS_EMULATORS = 'needs the Firebase emulators: npm run test:e2e:full'

type Json = Record<string, unknown>

const docsUrl = (): string => `${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents`

/** Empties the emulator's database, for a test about the whole store (import, restore). */
export async function clearStore(request: APIRequestContext): Promise<void> {
  const res = await request.delete(
    `${FIRESTORE}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`,
  )
  if (!res.ok()) throw new Error(`clearing the store failed: ${res.status()}`)
}

/** Swaps the emulator's security rules, as a deploy would. */
export async function loadRules(request: APIRequestContext, content: string): Promise<void> {
  const res = await request.put(`${FIRESTORE}/emulator/v1/projects/${PROJECT}:securityRules`, {
    data: { rules: { files: [{ name: 'firestore.rules', content }] } },
  })
  if (!res.ok()) throw new Error(`loading rules failed: ${res.status()} ${await res.text()}`)
}

export interface SeedItem {
  readonly code: string
  readonly page: number
  readonly nameAr: string
  readonly priceMinor: number
  readonly gtins?: readonly string[]
  /** Defaults to one shared test category; give an item its own to keep substitutes apart. */
  readonly category?: string
  readonly size?: string
}

function itemFields(item: SeedItem): Json {
  return {
    code: { stringValue: item.code },
    page: { integerValue: String(item.page) },
    category: { stringValue: item.category ?? 'فئة اختبار' },
    nameAr: { stringValue: item.nameAr },
    nameEn: { stringValue: '' },
    material: { stringValue: '' },
    size: { stringValue: item.size ?? '' },
    unit: { stringValue: 'قطعة' },
    supplier: { stringValue: 'مورد اختبار' },
    gtins: { arrayValue: { values: (item.gtins ?? []).map((g) => ({ stringValue: g })) } },
    authorityCode: { nullValue: null },
    priceMinor: { integerValue: String(item.priceMinor) },
    reorderManual: { nullValue: null },
    active: { booleanValue: true },
    // The item schema parses `updatedAt` as an object: a timestamp is one.
    updatedAt: { timestampValue: new Date().toISOString() },
  }
}

/** Writes (or overwrites) items, so a re-run starts from the same prices and GTINs. */
export async function seedItems(request: APIRequestContext, items: readonly SeedItem[]) {
  for (const item of items) {
    const res = await request.patch(`${docsUrl()}/items/${item.code}`, {
      headers: ADMIN,
      data: { fields: itemFields(item) },
    })
    if (!res.ok())
      throw new Error(`seeding ${item.code} failed: ${res.status()} ${await res.text()}`)
  }
}

export interface SeedStock {
  /** The movement id; the same id on a re-run overwrites it. */
  readonly id: string
  readonly itemCode: string
  readonly qty: number
  readonly batchNo: string
  readonly expiry: string
  readonly priceMinor: number
  /** Defaults to `إضافة`. A `تسوية` may carry a signed `qty`. */
  readonly type?: string
  /** Defaults to 2026-01-01. */
  readonly businessDate?: string
  /** The id of the movement this one reverses (it then needs a `reason`). */
  readonly reverses?: string
  readonly reason?: string
  /** Makes it a purchase from this company, of a receipt with the id `r-{id}`. */
  readonly supplier?: string
}

/** One movement as an entry holds it (no postedAt: the entry has it). */
function movementFields(row: SeedStock): Json {
  const none = { nullValue: null }
  return {
    id: { stringValue: row.id },
    type: { stringValue: row.type ?? 'إضافة' },
    itemCode: { stringValue: row.itemCode },
    qty: { integerValue: String(row.qty) },
    businessDate: { stringValue: row.businessDate ?? '2026-01-01' },
    priceMinor: { integerValue: String(row.priceMinor) },
    batchNo: { stringValue: row.batchNo },
    expiry: { stringValue: row.expiry },
    docNumber: none,
    reference: none,
    note: none,
    supplier: row.supplier === undefined ? none : { stringValue: row.supplier },
    source: {
      mapValue: {
        fields:
          row.supplier === undefined
            ? { kind: { stringValue: 'manual' }, id: none }
            : { kind: { stringValue: 'receipt' }, id: { stringValue: `r-${row.id}` } },
      },
    },
    substituteFor: none,
    reverses: row.reverses === undefined ? none : { stringValue: row.reverses },
    reason: row.reason === undefined ? none : { stringValue: row.reason },
    deviceId: { stringValue: 'e2e-seed' },
    createdBy: { stringValue: 'test-owner' },
  }
}

/** A manual journal entry holding one seeded movement, under the movement's id. */
function entryFields(row: SeedStock): Json {
  const none = { nullValue: null }
  return {
    kind: { stringValue: 'manual' },
    businessDate: { stringValue: row.businessDate ?? '2026-01-01' },
    postedAt: { timestampValue: new Date().toISOString() },
    createdBy: { stringValue: 'test-owner' },
    deviceId: { stringValue: 'e2e-seed' },
    movements: { arrayValue: { values: [{ mapValue: { fields: movementFields(row) } }] } },
    receipt: none,
    issue: none,
    target: none,
    reason: row.reason === undefined ? none : { stringValue: row.reason },
  }
}

/** Gives items a balance: one manual entry each (an إضافة unless it says otherwise), over REST. */
export async function seedStock(request: APIRequestContext, rows: readonly SeedStock[]) {
  for (const row of rows) {
    const res = await request.patch(`${docsUrl()}/entries/${row.id}`, {
      headers: ADMIN,
      data: { fields: entryFields(row) },
    })
    if (!res.ok()) throw new Error(`seeding ${row.id} failed: ${res.status()} ${await res.text()}`)
  }
}

/** A plain value as Firestore's REST writes it. */
function fieldOf(value: unknown): Json {
  if (value === null || value === undefined) return { nullValue: null }
  if (typeof value === 'string') return { stringValue: value }
  if (typeof value === 'number') return { integerValue: String(value) }
  if (typeof value === 'boolean') return { booleanValue: value }
  if (value instanceof Date) return { timestampValue: value.toISOString() }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(fieldOf) } }
  return {
    mapValue: {
      fields: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fieldOf(v)])),
    },
  }
}

/** Writes one posted document as the journal holds it, whatever its kind. */
export async function seedEntry(
  request: APIRequestContext,
  id: string,
  entry: Json & { readonly kind: string; readonly businessDate: string },
): Promise<void> {
  const whole = {
    postedAt: new Date(`${entry.businessDate}T10:00:00Z`),
    createdBy: 'test-owner',
    deviceId: 'e2e-seed',
    movements: [],
    receipt: null,
    issue: null,
    target: null,
    reason: null,
    ...entry,
  }
  const res = await request.patch(`${docsUrl()}/entries/${id}`, {
    headers: ADMIN,
    data: { fields: (fieldOf(whole) as { mapValue: { fields: Json } }).mapValue.fields },
  })
  if (!res.ok()) throw new Error(`seeding ${id} failed: ${res.status()} ${await res.text()}`)
}

/** Creates the owner account with the uid the emulator rules were rendered for. Idempotent. */
export async function ensureOwnerAccount(request: APIRequestContext, uid: string): Promise<void> {
  const res = await request.post(
    `${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:batchCreate`,
    {
      headers: ADMIN,
      data: {
        users: [
          {
            localId: uid,
            email: 'owner@example.test',
            displayName: uid,
            emailVerified: true,
            providerUserInfo: [
              {
                providerId: 'google.com',
                rawId: `${uid}-google`,
                email: 'owner@example.test',
                displayName: uid,
              },
            ],
          },
        ],
      },
    },
  )
  if (!res.ok()) throw new Error(`creating ${uid} failed: ${res.status()} ${await res.text()}`)
}

type FieldValue = {
  stringValue?: string
  integerValue?: string
  arrayValue?: { values?: FieldValue[] }
  mapValue?: { fields?: Record<string, FieldValue> }
}
export interface FirestoreDoc {
  readonly name: string
  readonly fields: Record<string, FieldValue>
}

/** The first document of `collection` whose `field` equals `value`, or null. */
export async function findDoc(
  request: APIRequestContext,
  collection: string,
  field: string,
  value: string,
): Promise<FirestoreDoc | null> {
  const res = await request.post(`${docsUrl()}:runQuery`, {
    headers: ADMIN,
    data: {
      structuredQuery: {
        from: [{ collectionId: collection }],
        where: {
          fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { stringValue: value } },
        },
        limit: 1,
      },
    },
  })
  const rows = (await res.json()) as { document?: FirestoreDoc }[]
  return rows[0]?.document ?? null
}

export async function getDocFields(
  request: APIRequestContext,
  path: string,
): Promise<FirestoreDoc['fields'] | null> {
  const res = await request.get(`${docsUrl()}/${path}`, { headers: ADMIN })
  if (res.status() === 404) return null
  return ((await res.json()) as FirestoreDoc).fields
}

/** Deletes a document as the emulator's admin (the rules forbid deleting movements). */
export async function deleteDocAdmin(request: APIRequestContext, path: string): Promise<void> {
  const res = await request.delete(`${docsUrl()}/${path}`, { headers: ADMIN })
  if (!res.ok()) throw new Error(`deleting ${path} failed: ${res.status()} ${await res.text()}`)
}

/** The movements an entry holds, in order. */
export const movementsOf = (entry: FirestoreDoc | null): Record<string, FieldValue>[] =>
  (entry?.fields.movements?.arrayValue?.values ?? []).map((v) => v.mapValue?.fields ?? {})

/** The posted entry whose field has this value, once the server has it. */
export async function waitForEntry(
  request: APIRequestContext,
  field: 'receipt.deliveryNo' | 'issue.rep' | 'target' | 'kind',
  value: string,
): Promise<FirestoreDoc> {
  let found: FirestoreDoc | null = null
  await expect
    .poll(async () => (found = await findDoc(request, 'entries', field, value)) !== null, {
      message: `the server has the entry with ${field} = ${value}`,
      timeout: 30_000,
    })
    .toBe(true)
  return found!
}

export const idOf = (doc: FirestoreDoc): string => doc.name.split('/').pop() ?? ''
export const intOf = (v: FieldValue | undefined): number => Number(v?.integerValue ?? Number.NaN)
export const stringsOf = (v: FieldValue | undefined): string[] =>
  (v?.arrayValue?.values ?? []).map((x) => x.stringValue ?? '')

export const stringOf = (v: FieldValue | undefined): string | null => v?.stringValue ?? null

interface IdpSession {
  readonly localId: string
  readonly email: string
  readonly displayName: string
  readonly idToken: string
  readonly refreshToken: string
  readonly expiresIn: string
}

/**
 * Signs in as the account `uid`: a real session from the Auth emulator, put where the Firebase SDK
 * keeps a signed-in user. It skips Google's popup, which has its own test (signin.spec.ts) and
 * loads scripts from Google's servers.
 */
export async function signInAsOwner(page: Page, uid: string): Promise<void> {
  const res = await page.request.post(
    `${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=${API_KEY}`,
    {
      data: {
        postBody: new URLSearchParams({
          id_token: JSON.stringify({
            sub: `${uid}-google`,
            email: 'owner@example.test',
            email_verified: true,
            name: uid,
          }),
          providerId: 'google.com',
        }).toString(),
        requestUri: 'http://localhost',
        returnSecureToken: true,
      },
    },
  )
  if (!res.ok()) throw new Error(`signing in failed: ${res.status()} ${await res.text()}`)
  const session = (await res.json()) as IdpSession
  expect(session.localId, 'the session belongs to the owner the rules allow').toBe(uid)
  const user = {
    uid,
    email: session.email,
    emailVerified: true,
    displayName: session.displayName,
    isAnonymous: false,
    providerData: [],
    stsTokenManager: {
      refreshToken: session.refreshToken,
      accessToken: session.idToken,
      expirationTime: Date.now() + Number(session.expiresIn) * 1000,
    },
    apiKey: API_KEY,
    appName: '[DEFAULT]',
  }
  await page.goto('/')
  await page.evaluate(
    ([key, value]) => localStorage.setItem(key!, value!),
    [`firebase:authUser:${API_KEY}:[DEFAULT]`, JSON.stringify(user)],
  )
  await page.reload()
  // The board shows on every width; the two jobs are in the rail on a wide one.
  await expect(page.getByRole('region', { name: 'ملخص المخزن' })).toBeVisible({
    timeout: 20_000,
  })
}

/** Every document of a small collection. */
export async function listDocs(
  request: APIRequestContext,
  collection: string,
): Promise<readonly FirestoreDoc[]> {
  const res = await request.get(`${docsUrl()}/${collection}`, { headers: ADMIN })
  return ((await res.json()) as { documents?: FirestoreDoc[] }).documents ?? []
}
