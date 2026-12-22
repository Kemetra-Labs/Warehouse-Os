# Architecture (v2)

## Storage: a journal

| Collection | What | Rules |
|---|---|---|
| `items/{code}` | The catalogue: names, GTINs, the item's own price | Edited in place |
| `entries/{id}` | One immutable entry per posted document, its movements inside | Create-only |
| `drafts/{id}` | Receipt and issue drafts | Editable until an entry with the same id exists |
| `settings/app` | App settings | Schema-checked |

Entry kinds: `receipt`, `issue`, `manual` (return or adjustment), `cancel`, `import`.

- **Ids are deterministic.** A draft is posted under its own id; its movements are `{id}-L{n}`.
  A cancel is `cancel-{id}` and its reversals are `rev-{movementId}`. Import chunks are
  `import-001`, `import-002`, …
- **Create-only means idempotent.** Sending the same entry twice lands once; the second send
  is refused because it would be an update.
- **A cancel needs its target.** The rules check that `entries/{target}` exists and is a receipt
  or an issue batch.

## What the screens read is derived

`src/domain/entry.ts → project()` turns items, entries and drafts into:

- movements (flattened, stamped with their entry's posting time),
- receipts and issue batches with their status (`cancelled` when `cancel-{id}` exists),
- items with **the price in use**: the latest non-cancelled purchase (by business date, then
  posting time), unless the price was set by hand afterwards (`items.priceSetAt`).

Nothing about a price is ever written when posting or cancelling, so nothing can drift.

## One way to post

`src/data/post.ts`: the entry goes into the IndexedDB outbox, then it is sent. When the
server refuses it, the server is asked: if it already holds the entry, the outbox entry is
cleared; otherwise it is kept as failed for the unsent screen. On start and when the network
comes back, pending entries are checked and sent again.

`src/data/posting.ts` builds each kind of entry from the domain rules.

## Store rules (decided 2026-12-21)

- Issuing is by item and quantity only, with no batch and no earliest-expiry-first rule.
  Balances are per item.
- Batch and expiry are recorded at receiving only. An expired batch is flagged, never blocked.

- An issue names no batch, so what is left of a batch is not known. The item card lists batches as
  received, and an expiry alert says "at most": the smaller of what was received and the balance.

## Reports

`src/domain/reports.ts`, all derived from the ledger:

- **Monthly statement.** Opening is every effect before the 1st, plus the workbook's opening rows.
  A cancel takes back the column of its original when both fall in the month; the cancel of an older
  document has its own column. Prices are those of the month's end. Movements posted after the month
  ended are counted on screen, since a printed copy would lack them.
- **Reorder list.** Demand is what was asked for: a substitute's pieces count for the item that was
  missing. Suggested = max(reorder point, monthly demand × cover) − balance.
- **Expiry.** Batches past their date, or within 90 or 180 days, of items with a balance.

## Loading and losing nothing

- An empty snapshot from the cache alone is not an answer: the shell shows a loading screen until
  the server is heard, never an empty store.
- The open receiving line is saved with its draft and comes back open (`splitOpenLine`).
- Rows of a document still in the outbox are held back from the Excel rows, and a backup taken then
  does not reset the reminder.

## Backup

The backup workbook has three readable sheets and a `بيانات الاستعادة` sheet holding every
item, entry and draft as JSON (split over rows when long), and the settings: the workbook import
mark and the ledger rows already pasted into Excel. A restore reads only that sheet, keeps each
entry's first posting time in `originalPostedAt`, writes cancels after their targets, and fills in
only the settings the database lacks.
