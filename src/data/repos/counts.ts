import type { StoredMovement } from '../../domain/cancel'
import { countedLines, scopeLabel, variance, type CountDraft } from '../../domain/count'
import { cairoToday } from '../../domain/dates'
import type { CountRow } from '../../domain/entry'
import type { Outbox } from '../outbox'
import {
  postCancelEntry,
  postCountEntry,
  type CancelAttempt,
  type CountPostResult,
} from '../posting'
import { entryDeps, mergeDraftDoc } from './entries'

type PostingOutbox = Pick<Outbox, 'put' | 'markAcked' | 'markFailed'>

export interface CountAuthor {
  readonly uid: string
  readonly deviceId: string
}

/**
 * Writes the lines of `draft` into an open count and leaves its other lines as they are, so a
 * device that was offline cannot wipe what another one counted. Rules refuse it once posted.
 */
export function saveCountDraft(id: string, draft: CountDraft): Promise<void> {
  const { businessDate, scope, lines } = draft
  return mergeDraftDoc(id, {
    kind: 'count',
    status: 'draft',
    businessDate,
    scope,
    lines: Object.fromEntries(lines.map((l) => [l.itemCode, l])),
  })
}

/** Posts a count (اعتماد) as one entry; works offline, like every post. */
export function postCount(
  input: CountAuthor & { readonly id: string; readonly draft: CountDraft },
  outbox: PostingOutbox,
): Promise<CountPostResult> {
  return postCountEntry({ ...input, today: cairoToday() }, entryDeps(outbox))
}

/** Cancels a posted count: a reversal for every difference it wrote. */
export function cancelCount(
  count: CountRow,
  input: CountAuthor & { readonly reason: string; readonly movements: readonly StoredMovement[] },
  outbox: PostingOutbox,
): Promise<CancelAttempt> {
  return postCancelEntry(
    {
      ...input,
      kind: 'count',
      docId: count.id,
      status: count.status,
      today: cairoToday(),
      label: `جرد ${scopeLabel(count.scope)}`,
      expectedMovements: countedLines(count.lines).filter((l) => variance(l) !== 0).length,
    },
    entryDeps(outbox),
  )
}
