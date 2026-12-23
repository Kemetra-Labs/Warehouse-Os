/**
 * What each screen posts, as entries. Pure: validates with the domain rules, builds the entry and
 * hands it to `queueEntry`. The Firebase side is injected (`PostDeps`).
 */
import {
  buildManualMovement,
  validateManual,
  type ManualInput,
  type ManualProblem,
} from '../domain/adjust'
import {
  planCancel,
  type CancelKind,
  type CancelProblem,
  type StoredMovement,
} from '../domain/cancel'
import { countedLines, scopeLabel, type CountDraft } from '../domain/count'
import {
  loanCancelProblems,
  loanProblems,
  paybackProblems,
  planLoan,
  planLoanCancel,
  planPayback,
  type Loan,
  type LoanInput,
  type LoanPermit,
  type PaybackInput,
} from '../domain/loan'
import { planReturn, type ReturnableLine } from '../domain/returns'
import {
  planReturnCancel,
  planSupplierReturn,
  returnProblems,
  type PlannedReturn,
  type ReturnInput,
  type SupplierReturn,
} from '../domain/supplierReturn'
import type { MovementRow } from '../domain/entry'
import { cancelEntry, countEntry, issueEntry, manualEntry, receiptEntry } from '../domain/entry'
import {
  toPostBatch as toIssueBatch,
  validateForPost as validateIssue,
  type BatchProblem,
  type IssueDraft,
  type PostItem as IssueItem,
} from '../domain/issue'
import type { StockView } from '../domain/issueStock'
import {
  toPostBatch as toReceiptBatch,
  validateForPost as validateReceipt,
  type ExistingReceipt,
  type PostItem as ReceiptItem,
  type PostWarning,
  type ReceiptDraft,
  type ReceiptIssue,
} from '../domain/receipt'
import { MAX_COUNT_LINES, type Receipt } from '../domain/types'
import { queueEntries, queueEntry, type PostDeps, type PostOutcome } from './post'

export interface Author {
  readonly uid: string
  readonly deviceId: string
  /** Today in Cairo, `YYYY-MM-DD`. */
  readonly today: string
}

export type PostResult =
  | { readonly ok: false; readonly issues: readonly ReceiptIssue[] }
  | {
      readonly ok: true
      readonly warnings: readonly PostWarning[]
      /** Settles when the server answers (never while offline). Never rejects. */
      readonly committed: Promise<PostOutcome>
    }

export interface ReceiptPostInput extends Author {
  readonly id: string
  readonly draft: ReceiptDraft
  readonly items: readonly ReceiptItem[]
  readonly existing: readonly ExistingReceipt[]
}

const receiptLabel = (draft: Pick<ReceiptDraft, 'deliveryNo' | 'supplier'>): string => {
  const no = draft.deliveryNo.trim()
  return no === '' ? `استلام ${draft.supplier.trim() || 'من غير شركة'}` : `استلام إذن ${no}`
}

export async function postReceiptEntry(
  input: ReceiptPostInput,
  deps: PostDeps,
): Promise<PostResult> {
  const issues = validateReceipt(input.draft, {
    today: input.today,
    existing: input.existing,
    selfId: input.id,
  })
  if (issues.length > 0) return { ok: false, issues }
  const ctx = { uid: input.uid, deviceId: input.deviceId }
  const batch = toReceiptBatch(input.draft, { id: input.id, items: input.items, ...ctx })
  const { committed } = await queueEntry(
    {
      id: input.id,
      entry: receiptEntry(input.draft, batch, ctx),
      label: receiptLabel(input.draft),
      gtinLinks: batch.gtinLinks,
    },
    deps,
  )
  return { ok: true, warnings: batch.warnings, committed }
}

export type IssuePostResult =
  | { readonly ok: false; readonly problems: readonly BatchProblem[] }
  | { readonly ok: true; readonly committed: Promise<PostOutcome> }

export interface IssuePostInput extends Author {
  readonly id: string
  readonly draft: IssueDraft
  readonly items: readonly IssueItem[]
  readonly stock: StockView
}

export async function postIssueEntry(
  input: IssuePostInput,
  deps: PostDeps,
): Promise<IssuePostResult> {
  const problems = validateIssue(input.draft, { today: input.today, stock: input.stock })
  if (problems.length > 0) return { ok: false, problems }
  const ctx = { uid: input.uid, deviceId: input.deviceId }
  const batch = toIssueBatch(input.draft, { id: input.id, items: input.items, ...ctx })
  const { committed } = await queueEntry(
    {
      id: input.id,
      entry: issueEntry(input.draft, batch, ctx),
      label: `دفعة صرف ${input.draft.number}`,
      gtinLinks: [],
    },
    deps,
  )
  return { ok: true, committed }
}

export type CountPostResult =
  | { readonly ok: false; readonly message: string }
  | { readonly ok: true; readonly committed: Promise<PostOutcome> }

/** Posts a stock count. A count that found no difference is posted too: it says so. */
export async function postCountEntry(
  input: Author & { readonly id: string; readonly draft: CountDraft },
  deps: PostDeps,
): Promise<CountPostResult> {
  const counted = countedLines(input.draft.lines).length
  if (counted === 0) return { ok: false, message: 'لسه ما اتعدّش أي صنف.' }
  if (counted > MAX_COUNT_LINES) {
    return { ok: false, message: `الجرد الواحد آخره ${MAX_COUNT_LINES} صنف. اجرد فئة فئة.` }
  }
  const ctx = { uid: input.uid, deviceId: input.deviceId }
  const entry = countEntry(input.id, input.draft, input.today, ctx)
  const label = `جرد ${scopeLabel(input.draft.scope)}`
  const { committed } = await queueEntry({ id: input.id, entry, label, gtinLinks: [] }, deps)
  return { ok: true, committed }
}

export type CancelAttempt =
  | { readonly ok: false; readonly problem: CancelProblem }
  | { readonly ok: true; readonly committed: Promise<PostOutcome> }

export interface CancelRequest extends Author {
  readonly kind: CancelKind
  readonly docId: string
  readonly status: Receipt['status']
  readonly reason: string
  /** Every movement the app knows. */
  readonly movements: readonly StoredMovement[]
  readonly expectedMovements: number
  /** Words for the unsent screen, e.g. "إذن 19808953". */
  readonly label: string
}

export async function postCancelEntry(
  input: CancelRequest,
  deps: PostDeps,
): Promise<CancelAttempt> {
  const outcome = planCancel(input)
  if (!outcome.ok) return outcome
  const { id, entry } = cancelEntry(input.docId, outcome.plan, input.today, input)
  const { committed } = await queueEntry(
    { id, entry, label: `إلغاء ${input.label}`, gtinLinks: [] },
    deps,
  )
  return { ok: true, committed }
}

export type ManualAttempt =
  | { readonly ok: false; readonly problems: readonly ManualProblem[] }
  | { readonly ok: true; readonly committed: Promise<PostOutcome> }

/**
 * A return or an adjustment. The id is a UUID made once by the caller, so pressing the button
 * twice or retrying writes it at most once.
 */
export async function postManualEntry(
  input: Author & { readonly id: string; readonly form: ManualInput },
  deps: PostDeps,
): Promise<ManualAttempt> {
  const problems = validateManual(input.form, input.today)
  if (problems.length > 0) return { ok: false, problems }
  const movement = buildManualMovement(input.form, input)
  const label = `${movement.type} ${movement.itemCode}`
  const { committed } = await queueEntry(
    { id: input.id, entry: manualEntry(input.id, movement), label, gtinLinks: [] },
    deps,
  )
  return { ok: true, committed }
}

export interface BatchReturn extends Author {
  readonly batchId: string
  readonly lines: readonly ReturnableLine[]
  /** What came back of each issued movement, by its id. */
  readonly quantities: ReadonlyMap<string, number>
}

/**
 * What came back of a posted batch: one entry per line. The ids are fixed by the lines and
 * quantities, so if one cannot be queued, the same input again writes only what is missing.
 */
export async function postBatchReturn(input: BatchReturn, deps: PostDeps): Promise<ManualAttempt> {
  const plan = planReturn(input.lines, input.quantities, input)
  if (!plan.ok) return plan
  const sent: Promise<PostOutcome>[] = []
  for (const { id, movement } of plan.returns) {
    const label = `مرتجع ${movement.itemCode} · ${movement.reference ?? 'دفعة صرف'}`
    const entry = manualEntry(id, movement)
    const { committed } = await queueEntry({ id, entry, label, gtinLinks: [] }, deps)
    sent.push(committed)
  }
  return {
    ok: true,
    committed: Promise.all(sent).then((all) => all.find((o) => o !== 'acked') ?? 'acked'),
  }
}

export type ReturnAttempt =
  | { readonly ok: false; readonly problems: readonly string[] }
  | { readonly ok: true; readonly committed: Promise<PostOutcome> }

/** One manual entry per line, all held on the device before any is sent. The ids are fixed. */
async function queueLines(
  lines: readonly PlannedReturn[],
  labelOf: string,
  deps: PostDeps,
): Promise<ReturnAttempt> {
  const payloads = lines.map(({ id, movement }) => ({
    id,
    entry: manualEntry(id, movement),
    label: `${labelOf} · ${movement.itemCode}`,
    gtinLinks: [],
  }))
  const { committed } = await queueEntries(payloads, deps)
  return { ok: true, committed }
}

/** A permit of goods going back to a company. */
export async function postSupplierReturnEntry(
  input: Author & { readonly permit: ReturnInput; readonly movements: readonly MovementRow[] },
  deps: PostDeps,
): Promise<ReturnAttempt> {
  const problems = returnProblems(input.permit, input)
  if (problems.length > 0) return { ok: false, problems }
  const lines = planSupplierReturn(input.permit, input)
  return queueLines(lines, `مرتجع للشركة إذن ${input.permit.number}`, deps)
}

export async function postSupplierReturnCancelEntry(
  input: Author & {
    readonly permit: Pick<SupplierReturn, 'id' | 'number' | 'lines'>
    readonly reason: string
    readonly movements: readonly MovementRow[]
  },
  deps: PostDeps,
): Promise<ReturnAttempt> {
  if (input.reason.trim() === '') return { ok: false, problems: ['اكتب السبب.'] }
  const lines = planReturnCancel(input.permit, input.movements, input)
  return queueLines(lines, `إلغاء مرتجع للشركة إذن ${input.permit.number}`, deps)
}

/** A new loan, either way. */
export async function postLoanEntry(
  input: Author & { readonly loan: LoanInput; readonly movements: readonly MovementRow[] },
  deps: PostDeps,
): Promise<ReturnAttempt> {
  const problems = loanProblems(input.loan, input)
  if (problems.length > 0) return { ok: false, problems }
  return queueLines(planLoan(input.loan, input), `سلف إذن ${input.loan.number}`, deps)
}

export async function postPaybackEntry(
  input: Author & {
    readonly loan: Loan
    readonly payback: PaybackInput
    readonly movements: readonly MovementRow[]
  },
  deps: PostDeps,
): Promise<ReturnAttempt> {
  const problems = paybackProblems(input.loan, input.payback, input)
  if (problems.length > 0) return { ok: false, problems }
  const lines = planPayback(input.loan, input.payback, input)
  return queueLines(lines, `رد سلف إذن ${input.payback.number}`, deps)
}

export async function postLoanCancelEntry(
  input: Author & {
    readonly loan: Loan
    readonly permit: LoanPermit
    readonly reason: string
    readonly movements: readonly MovementRow[]
  },
  deps: PostDeps,
): Promise<ReturnAttempt> {
  const problems = loanCancelProblems(input.loan, input.permit, input)
  if (problems.length > 0) return { ok: false, problems }
  const lines = planLoanCancel(input.permit, input)
  return queueLines(lines, `إلغاء سلف إذن ${input.permit.number}`, deps)
}
