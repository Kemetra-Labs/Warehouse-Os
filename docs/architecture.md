# Architecture (v2)

## Storage: a journal

| Collection | What | Rules |
|---|---|---|
| `items/{code}` | The catalogue: names, GTINs, the item's own price | Edited in place, compared first |
| `entries/{id}` | One immutable entry per posted document, its movements inside | Create-only |
| `drafts/{id}` | Receipt and issue drafts | Editable until an entry with the same id exists |
| `settings/app` | App settings | Schema-checked |
| `orders/{code}` | What is on the way of an item | Schema-checked |
| `pastOrders/{id}` | An order that is over | Schema-checked |
| `kits/{id}` | Items that go out together, under a name | Schema-checked |
| `settlements/{id}` | How a missing piece was closed | Owner creates and deletes, never edits |
| `parityWeeks/{saturday}` | A week's comparison with the workbook | Schema-checked, never deleted |
| `photos/{code}` | An item's small photo (320 px) | Owner only, JPEG, size-limited |
| `photoFiles/{code}` | Its large photo (1200 px) | The same |
| `invoicePages/{id}` | A photographed page of a receipt's invoice, without the picture | Owner creates and deletes, never edits |
| `invoiceFiles/{id}` | The picture of a page (1800 px) | The same, JPEG, size-limited |
| `signedPages/{id}` | A photographed page of a permit's signed paper, without the picture | Owner creates and deletes, never edits |
| `signedFiles/{id}` | Its picture (1800 px), under the same id | The same, JPEG, size-limited |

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
comes back, pending entries are checked and sent again. If the network goes before the answer, it stays pending and is
asked about again.

A refused entry stays failed until a person settles it on the unsent screen
(`src/data/refused.ts`). The server gives no reason, so the likely one is worked out from what the
rules ask for and what the device knows. Then:

- **Fix.** A receipt, an issue or a count goes back to its draft, and posting it again replaces the
  entry under the same id. When the draft differs from what was refused, the storekeeper picks, and
  the refused content can no longer be sent again as it is. A return or an adjustment opens its form
  filled in; saved, it replaces the entry. A cancel or a return from a batch opens its document.
- **Cancel.** The entry is `dropped`: never sent, no longer counted, kept with its content, and it can
  be brought back. Its draft is deleted only if it holds the same. The refused lines of one permit
  go together. When the server may have taken it after all, it is asked first.
- **Stale.** A cancel, a return, a permit line or a shelf count holds quantities worked out from the
  store of that moment. Once its document moved on it cannot be sent again as it is, and a stock count
  always goes through its review.
- Every sending has an `attempt`: a late answer to an older one never touches what is held now.

The sync pill (`src/data/sync.ts`) says synced only after the server itself has answered since the
app opened. Deletes count as waiting too, though no snapshot shows them. A refused edit (no outbox
entry holds it) is remembered on the device until it is dismissed. Known limit: an edit made
offline and refused after the app was closed and opened again is not told.

`src/data/posting.ts` builds each kind of entry from the domain rules.

## Editing one item from two devices

`src/domain/itemEdits.ts`, `src/data/itemEdits.ts`. An item edit does not go into Firestore's own
queue, which would write over whatever the server holds by then. It is held in localStorage with the
value each field had, shown over the server's items meanwhile (`withHeld`), and sent in a transaction
that compares field by field:

- The server holds a value this device had seen: the field is written.
- It holds another one: nothing is written over. The server's value stays in use, and home, the item's
  card and the unsent screen ask which one stays (`ItemClashes`).
- A price typed offline is stamped with the time it was typed, so a receipt posted after it still has
  the last word, and never earlier than the receipt whose price it replaced. Known limit: typed between two offline receipts of one item that
  arrive after midnight, it wins over the second one too.
- Barcodes are a set, so both devices' additions and removals go in.
- A new item never lands on a code that is taken. With the same name it is one item, compared by
  field; with another name it is kept, to be saved under a new code or let go.

Moving items to a category or a place goes the same way, and so does what a person takes from a
file over the program's value, authority codes included. The items a workbook import adds and a
restore are written directly. Only a device with this version compares, so both must be updated.
When the browser's storage is full, a waiting edit lasts only as long as the app stays open.

## Store rules (decided 2026-12-21)

- Two companies can use one delivery number (decided 2026-12-23). A company's number is taken once.
  Under another name, or none, posting asks first, since it can be the same delivery. A receipt with
  no company cannot be posted with a number another one has.
- One paper posted from two offline devices is two receipts, and nothing on the server stops it. Home
  lists them until one is cancelled (`repeatedDeliveries`): one number of one company, or one number,
  invoice and set of pieces under another name. The company statement is not final until then.
- Issuing is by item and quantity only, with no batch and no earliest-expiry-first rule.
  Balances are per item.
- Batch and expiry are recorded at receiving only. An expired batch is flagged, never blocked.

- An issue names no batch, so what is left of a batch is not known. The item card lists batches as
  received, and an expiry alert says "at most": the smaller of what was received and the balance.

## Numbers that look mistyped

`src/domain/unusual.ts`. A posted document is never edited, so before posting the storekeeper is asked
about a quantity over 4 times the most one earlier document of that kind held of the item (10 pieces
or more, and at least 2 earlier documents), and on a receipt about a price twice or half the one
before. It is a question with a tick, never a block; cancelled documents and the workbook's opening
balances do not set what is usual.

## Reports

`src/domain/reports.ts`, all derived from the ledger:

- **End-of-day sheet** (`src/domain/daySheet.ts`). One day's movements by the date on the documents,
  in, out, back, settled and cancelled, with each item's balance when the day ended. A document
  posted and cancelled on the day is named and counted nowhere. One that reached the
  server after the day, or on it under another date, is named too, and so is an older one that came
  later and changed a balance: a sheet already signed can lack them. The time of printing is on it.
- **Monthly statement.** Opening is every effect before the 1st, plus the workbook's opening rows.
  A cancel takes back the column of its original when both fall in the month; the cancel of an older
  document has its own column. Prices are those of the month's end. Movements posted after the month
  ended are counted on screen, since a printed copy would lack them.
- **Month-end file** (`src/domain/monthEnd.ts`, `/reports/month-end`). One print of the month's
  papers: statement, shortages, count records, open loans, missing pieces. Each is a `ReportPaper`
  on its own page, after a first page that lists them; one the month had none of is listed and not
  printed. Loans and missing pieces are as of the month's last day, so what was closed later is
  still open in it. Daily counts share one paper. A count cancelled after the month stays, marked,
  and so do a cancelled receipt's missing pieces unless a corrected copy took its place, because the
  month's statement still has them. A cancelled issue leaves the shortages, as that paper says.
- **Custody handover** (`src/domain/handover.ts`, `/reports/handover`). One print for leave, a transfer
  or a count committee: a first page with what each part is worth, what is signed for and the
  signatures, then the balances (with empty columns for what the other side counts), the count
  differences, the open loans and what the companies owe, each on its own page. It is the store as a
  day ended (`src/domain/asOf.ts`, shared with the month-end file). An item's
  differences are those since the last count of the whole store that held it, since such a count can
  leave items out; short and over are never netted, and no two parts are
  added together. Items with a balance that were not counted since are counted on the paper. Nothing
  of it is stored, the names typed on it included.
- **Reorder list.** Demand is what was asked for: a substitute's pieces count for the item that was
  missing. Suggested = max(reorder point, monthly demand × cover) − balance − on the way.
- **Budget** (`src/domain/budget.ts`), on the reorder list. Given an amount, the list becomes what to
  buy first: piece by piece to the item that will miss it soonest, by balance, what is on the way and
  monthly demand, so a dear item asked for once a year waits for the everyday ones; below zero before all, then the more asked for, then the cheaper. Never more than
  the list suggests. Items the money does not reach, and items with no price, are listed apart. The
  plan is over all companies; choosing one shows its part, and its paper and file say nothing of the
  budget. Recording an order takes its cost off the amount, and undoing it gives it back; the amount is in the address and stored nowhere.
- **Reorder point.** From the movements that stand (decided 2026-12-23): neither the pieces nor the
  dates of a cancelled document count (`withoutCancelled`). The workbook counts them, so the two can
  differ, and the import comparison (`parity.ts`) keeps the workbook's way.
- **Shortages and substitutes** (`src/domain/shortages.ts`). A posted batch is always covered, so a
  missing piece shows as a substitute in its place or an issue below zero with a written reason (two
  offline devices that share the last piece write none). The price difference uses the prices of
  that day, before any return.
- **Repeated shortages** (`src/domain/repeatedShortages.ts`). Items short in two posted counts or more
  of the period. Each shortage shows what moved since the count before it: a count line's mark
  (`bookMark`) tells which movements it knew, whatever order the server had them in, and the clock
  does when the mark cannot. What can explain it is only pointed at: one other item of its category
  over by the same number in the same count, the same number over in the next count or the one before,
  pieces that went out before the count and were written after it, a receipt cancelled after it, or the
  reason in the count. When two items could be the other one, none is named, and written damage stands
  over a coincidence. A settlement by hand is not read as an explanation. The workbook's count losses
  are shortages too, but its counts that matched are not known. A count that had not seen what an
  earlier one wrote off is held against the balance after it, so one shortage is not counted twice.
- **Stagnant items** (`src/domain/stagnant.ts`). Items in stock, with the whole months since the
  last issue that did not all come back to its batch, or since the empty shelf was filled if
  nothing left it after. A settlement never fills a shelf; the workbook's count losses are not
  issues, a count's "issued unrecorded" is. A return typed by hand names no batch, so it cannot
  undo an issue here. Stopped items are listed too.
- **Prices** (`src/domain/prices.ts`). An item's price trail, on its card, is read from the standing
  receipts, plus the last price written by hand (earlier ones are not kept) and what it cost before
  its first receipt. The store-wide report compares the price before a period with the last in it.
- **Representative statement** (`src/domain/repStatement.ts`). Posted batches of a period per
  representative, by batch and by item. A return counts against its batch whenever it came, at the
  price of issue; one in the period of an older batch is told apart, outside the figures. Pieces
  returned beyond what a batch issued are left out and pointed at. Names are free text, so
  spellings that differ only in Arabic letter forms, dots or spaces are one person, and the
  statement lists them.
- **Company statement** (`src/domain/supplierStatement.ts`). Posted receipts of a period per company:
  invoiced against counted, line by line, at the invoice's price. Short and over are never set against
  each other. The statement's own figures are what the receipts said then; what was closed since is
  counted beside them, from Missing pieces below.
- **Company deliveries** (`src/domain/supplierDelivery.ts`). Per company, the days from the recorded
  order to the last piece it brought of it, each item apart, and the shortage of its invoices. The
  usual figure is the middle one, rounded up: at least half came within it. Only orders that came
  whole are timed, by the company on the receipt; what is waiting or was given up counts on the
  company of the item's card, for nothing else tells it. Pieces added to an open order are timed from
  its first day.
- **Prices by company** (`companyPrices` in `src/domain/prices.ts`). The last price of each company
  for an item, from standing receipts only, shown while an order is prepared and on the item card
  when two companies or more sold it. Never printed: the order paper can go to one of them.
- **Batch trace** (`src/domain/batchTrace.ts`), for a recall. Issues carry no batch, so it lists
  where the batch came from (cancelled receipts too), the most that can be left, and every issue it
  could have left with, even one below zero before the receipt was recorded. Where the journal
  cannot know (a negative balance, pieces without a number, a write-off), it says so, on paper too.
- **Item statement** (`src/domain/itemStatement.ts`). One item's movements over a period with a
  running balance, for print. Movements before the period are its opening balance.
- **Expiry.** Batches past their date, or within 90 or 180 days, of items with a balance.

## What needs someone today

`src/ui/screens/Today.tsx`, on home. It keeps nothing of its own: batches past their date or within 90
days of it, orders asked for 14 days ago or more (`LATE_ORDER_DAYS`; no company's promised day is
recorded), missing pieces not closed, open loans either way, however new, and permits with no signed
copy. A row leaves when its
own screen settles it, except a batch: issues name none, so one that is gone stays, with a warning to
look at the shelf, until the item's balance is zero. Until the orders or the closings are known, the list says so and does not
call the store clear.

## Below zero

`src/domain/negative.ts`, `NegativeCause.tsx`. A balance below zero means something was not recorded,
or was recorded wrong, so the adjust screen asks why before it saves anything. A delivery goes to
its receipt, a wrong receipt to its cancel, a return or a wrong issue to its batch; only a count of the shelf becomes a `تسوية`, to
the number counted and not to zero, with that number in the reason. The screen names the movement
that crossed zero, and warns of an unposted receipt that holds the item: settling and then posting
it counts the pieces twice. If the item moves after the shelf number is typed, it asks for a new count.

## Returns from a batch

`src/domain/returns.ts`. A posted issue is never edited, so what comes back is one manual entry per
movement, `ret-{issue movement}-{returned so far}-{quantity}`, whose `source.id` is the batch. The
same return from two offline devices is one document; two different ones are both kept, and the
batch says when more came back than went out. Each goes in at the issue's price. Cancelling the batch reverses its returns too. A return lowers the item's demand.

## Returns to a company

`src/domain/supplierReturn.ts`. What goes back to a company is one permit of up to 50 lines, each a
manual تسوية that takes the pieces off the stock, under `sr-{uuid}-L{n}` with `source.id` the permit.
No new kind of entry, so the rules and the backup are unchanged. Cancelling writes the reversal of
every line. The permit prints, is listed on the company's statement (netted against nothing), and is
numbered after the highest number seen: two devices offline can give the same number. More pieces
than the store holds are refused on screen.

## Loans between hospitals

`src/domain/loan.ts`. Pieces lent to another hospital (`ln-…`) or borrowed from one (`lb-…`), on a
printed permit. As a return to a company, each line is a manual تسوية tied to the others by
`source.id`, so no rules change. What is paid back is written under the same loan, on its own permit,
at the loan's price; what is still owed is derived from the journal. A loan with something paid back
is cancelled only after that is. A payback may name the batch that came back or no batch at all, so
batch trace and expiry alerts count as still lent only what surely is.

## Ready kits

`src/domain/kits.ts`. A kit is a name and up to 50 items with their quantities, kept in `kits/{id}`. It
is made from what an issue batch asks for, and adding one adds its items to the batch as if each had
been picked: stock, substitutes and reasons work as for any item. It is no document and moves no stock.
A name that exists is replaced. An item that was stopped or removed is left out and named. The last
device to write a kit wins. A backup holds kits, and a restore writes only the ones that are missing.
An app older than kits refuses a backup that has them. Deploy the rules first.

## Missing pieces

`src/domain/missing.ts`. A shortage (invoiced more than counted on a posted receipt) stays owed until
it is closed: it came on a later receipt, a credit note took it off the bill, or it was dropped from
the claim. Each closing is written once in `settlements/{id}` and can only be deleted. It moves no
stock. A closing whose receipt was cancelled follows the corrected copy by company and delivery
number; if none takes it, it closes nothing and the screen lists it for deletion. Two devices with no
network can close the same pieces twice; the screen and the printed claim say so.

The rules must be deployed before the first closing, and an app older than this refuses a backup
that holds any.

## Orders

`src/domain/orders.ts`. What was asked of the suppliers is kept in `orders/{code}`, one per item: how
many pieces, the day, and the receipts that were there already (`known`). It is no document and moves no stock.

- **Nothing marks an order as arrived.** Every receipt dated on its day or later is taken off it, unless
  it is in `known`; a cancelled receipt puts its pieces back. Names, not clocks: a device can write an
  order or a receipt down offline and send it hours later. The corrected copy of a receipt counts only if the
  first one did. It is told by its delivery number, so a copy with another number or none, or one posted
  after an order that is younger than the cancel, is taken for a new delivery: correct the order then.
  The other way round, another company's delivery with the number of a cancelled receipt is not counted.
- The last device to write an order wins, so one edited offline can replace a newer one.
- An item has one order. Asking for more while some is on the way adds to it and keeps its day. Writing
  it again keeps what arrived inside it, so a later cancel still works (`orderFor`).
- **An order that is over is put away** in `pastOrders/{item}_{day}` just before it is replaced or
  deleted: when the item is asked for again after it came whole, or when the person says the
  company will not bring the rest (`gaveUp`). One written by mistake is only deleted. What came for it
  is still derived from the receipts, up to the day it was put away. The id is the same on both devices, so
  of two orders of an item on one day only the last is timed. A receipt is of one order: the later one's
  when both could take it.
  Under rules older than it, orders are recorded and nothing is put away. An app older than it refuses
  a backup that holds any.
- An item that what is on the way covers leaves the reorder list. When less came and no more will, the
  person corrects the order or drops it, and the item is asked for again.
- Orders have a listener of their own (`useSideCollection`, shared with the photos): no screen waits
  for them. Until they are known the list says so and records nothing. Deploy the rules first.
- A backup holds them, and a restore writes them only for items that have none. An app older than orders
  refuses a backup that has them.

The order sheet can open WhatsApp with the order as a message (`src/domain/orderMessage.ts`), when
all its items are of one company. No number is stored: the person picks the contact, and sends it.

## Item photos

- **Photos live in Firestore**, as JPEG data URLs, because Firebase Storage needs a paid plan. They
  are shrunk on the device (`src/data/shrinkPhoto.ts`), which also drops the camera's location data.
- The small photos have a listener of their own (`PhotosProvider`), so every list shows them offline.
  The large one is read when the card opens; offline, the small one stands in.
- Both sizes of a photo carry one `version`: a large one cached from before a change never shows.
- No screen waits for photos: with rules deployed before they existed, reading them is refused and the
  app works without them. Deploy the rules before adding the first one.
- Writes are sent in order, so documents posted after many offline photos reach the server after them
  (they stay in the outbox until then).
- A backup holds the small photos only. An app older than photos refuses a backup that has them.

## Photos of the company's invoice

- They hang on the receipt's id (`invoicePages.receiptId`), not in its entry, which is create-only. So
  they can be added on the review, or after posting, and a receipt posts the same without them.
- Every device listens to the small `invoicePages`; a picture is read when a receipt or متابعة الناقص
  shows it. One never opened on a device does not show there offline.
- The corrected copy of a cancelled receipt gets pages of its own on the same pictures (`fileId`). So a
  cancelled receipt keeps its pages and pictures: the rules refuse to delete them, also for a device
  that has not heard of the cancel. Deleting a copied page leaves the picture.
- Deleting a draft deletes its pages in a transaction that first asks the server whether it was posted:
  they are then the receipt's. A posting of it that waits in this device's outbox, also a refused one,
  keeps them too. Offline they are left behind, where nothing shows them. A posting that
  still waits on the other, offline device cannot be known: its receipt loses the photos.
- A page is some 400 KB, so the backup workbook lists the pages and not the pictures. Those are files
  beside it in the backup folder (see Backup).
- Deploy the rules before adding the first one.

## The signed paper of a permit

`src/domain/voucherCode.ts`, `src/domain/signedPapers.ts`, `SignedPapers.tsx`, `/signed`.

- **Every permit prints a barcode**: receipt, issue, return to a company, loan and each payback, and the
  Excel files of a receipt and an issue (the others have none). It is `W-` and 8 letters worked out from the document's id
  (`voucherCode`), so nothing is stored for it. **Never change how it is worked out**: papers already
  printed would lose their documents. The letters are under the bars and on every later page.
- `/signed` reads it with the camera, or typed, and opens the document. It looks among the documents this
  device holds, so one made offline elsewhere is not found until it arrives. Two documents with one
  code (about one chance in a hundred thousand in a store of 5,000) are both offered.
- **The photos** hang on the document's id (`signedPages.docId`), as an invoice's do on its receipt; a
  payback's is `{loan}-B-{payback}`. They share `PagePhotos` with the invoices. They can be added once
  the document is posted. The app keeps those of a cancelled one; the rules do not hold that.
- A corrected copy is a new permit with a code of its own: it is printed and signed again.
- Home lists the permits with no signed copy (`unsignedVouchers`), counting those posted from
  `SIGNED_SINCE` on. Older ones can be photographed too, but are not asked for.
- The backup workbook lists the pages; the pictures are files beside it in the backup folder, as an
  invoice's. Deploy the rules before the first one.

## Categories

- **A category is only the name its items share** (`items.category`). `/items/categories` moves items
  between names, which also makes, renames and merges categories. A category under an open stock
  count this device knows of is left alone, since the count finds its items by that name.

## Places

- **Where an item is kept** is free text on the item (`items.location`: "رف 3"), absent until it is
  set. `/items/locations` sets it on many items at once. It shows while issuing and on the item card,
  and orders the count and its paper sheet, items with no place last (`compareByLocation`).
- Deploy the rules before the first one: older rules refuse the field. An item without a place is
  written without the field, so older rules still take it.

## Stock count

`src/domain/count.ts`. A count of the store or of one category is a draft (`kind: 'count'`) until it
is posted as one entry.

A short daily count (`src/domain/dailyCount.ts`) is the same draft over a few chosen items: those below
zero, longest uncounted, moving most and worth most. Its `scope` holds their codes (`daily:[…]`), so
it needs no rules change. One is offered a day.

- Each line keeps what was counted, the book balance at that moment, the price and the time.
  The difference is counted minus that balance, posted as a signed `تسوية`, so what is issued or
  received after an item was counted is never undone.
- What the ledger wrote on an item after it was counted is read in `src/domain/countCheck.ts`. Goods
  that moved keep the difference. A correction of the book (another count's `تسوية`, the cancel of
  an older document) joins the line's book balance, so one shortage is not written off twice. A
  `تسوية` by hand can be either: the review asks, and the count is not posted without an answer.
  Which movements came after is told by the mark each line keeps of the ones it knew (`bookMark`),
  not by clocks. When it cannot be told, or another
  count found something else, the item must be counted again.
- Two counts posted offline without seeing each other can still settle one item twice: both records
  name those items, and a new count of them settles it.
- What a device counted stays on it (`src/data/heldCounts.ts`) until the count is posted with it. If
  the count was posted or deleted elsewhere, or its write was refused, a new count is offered.
- What was not counted is not zero: its balance stays, and the review says how many there are.
  An item counted as matching stays in the record and writes no movement.
- The book balance is not shown while counting, only in the review.
- Two devices can count one draft. It keeps the lines of each device apart, and a device writes only
  its own; the latest line of an item is picked on reading, whatever order the writes arrived in. A
  cleared line is kept as `countedQty: null`, so an older count cannot bring it back.
- A cancel reverses the count's movements, as for a receipt or an issue.
- The `count` key is sent for counts only. Rules deployed before counts existed refuse a count and
  still take everything else: deploy the rules, then update both devices, before the first count.

## Letting the workbook go

`src/domain/parityWeeks.ts`. Choosing the workbook on `/import` after it was imported compares it with
the ledger, and the result is kept in `parityWeeks/{the week's Saturday}`: items compared, items that
match, and how many movements the program holds that did not come from the workbook.

- It is recorded once per file chosen, only while the server holds exactly the entries that were
  compared (`isServerLedger`): not offline, nor with a document still waiting here or on its way. The
  week's last comparison replaces the one before it, so a difference that was put right does not stay.
- Four weeks that match (`WEEKS_TO_RETIRE`) say the workbook can go. A difference starts the count
  again. A match with no new movement since the last week that counted proves nothing and does not
  count, nor does one within 5 days of it. A week with no comparison does neither: balances add up, so the next match covers it.
- Four weeks stay four when he stops comparing, since then the workbook is gone. The screen says up to
  which day it matched, and asks for a last comparison.
- It proves that the two agree, not that both are right. Rows pasted from the export agree by themselves.
- A backup holds them. An app older than this refuses a backup that has any. Deploy the rules first.

## Training mode

`src/training/`. The whole app over a made-up store, to practise on. Everything is the app's own code
but the bottom layer:

- The mode is read once when the page loads and changed only by loading it again (`mode.ts`), so a page
  is real or training for its whole life. It belongs to the browser tab. A page the way back brings
  alive in a tab of the other mode is loaded again (`keepToMode`).
- In training Firebase never starts. `src/data/firestore.ts` hands out the functions of
  `localFirestore.ts`, a small Firestore in the tab that refuses what the rules refuse of the journal.
  **Repos import Firestore from there, and what a device keeps goes through `deviceStorage()`**: a lint
  rule holds both. The outbox has a database of its own.
- An amber frame, a mark in place of the sync pill, and a word across every printed page say so. An
  Excel file has it at the head of each page and in its name, and an order message in its first line.
- The backup, the restore, the workbook rows and the imports are not there: a file of made-up documents
  must not reach the workbook, or the real store.
- Leaving wipes it. When the app was closed in training, the next start asks which store to open
  (`AskMode`): opening either without a word could put practice in the ledger or lose real work.
- Real documents that wait on the device stay in their outbox, and are sent after leaving.

## Loading and losing nothing

- An empty snapshot from the cache alone is not an answer: the shell shows a loading screen until
  the server is heard, never an empty store.
- The open receiving line is saved with its draft and comes back open (`splitOpenLine`).
- Rows of a document still in the outbox are held back from the Excel rows, and a backup taken then
  does not reset the reminder.

## Taking an item's details from a file

`src/domain/itemDiffs.ts`. The workbook import never changes an item that exists. Where the two
differ, the screen shows the program's value beside the file's, and the program's stays unless a
person picks the other. Before the import the choices go with it; afterwards the same file can be
chosen again, for the comparison and for these choices only. An empty cell is no difference, the
price compared is the one in use, and a barcode is added to the ones the item has. The authority
code file works the same way for an item that already has another code.

## Backup

A batch of an import or a restore that gets no answer neither fails nor ends: Firestore keeps it and
sends it when the network is back (reads and the settings transaction do fail, with a message). The screen says so after 15 seconds (`useStalled`), and a run
that was cut off is started again only after what it left on the device has been answered.

**A folder chosen once** (`BackupFolderProvider`, `saveToFolder.ts`; Chrome and Edge). Its handle is
kept in IndexedDB. Each time the app opens, and on each new day it stays open, a backup is saved there
once the server has answered for every collection and is still heard (`live.ts`). If documents still
waited on the device, it is saved again when they have gone, and only that one quiets the reminder.
One with documents the app cannot read never does. The home screen speaks only when the
browser wants the permission again or the folder cannot be written; an installed app keeps the
permission.

- One workbook a day. The same day's file is replaced only by the device that wrote it, and only by one
  with as many documents: fewer means the store lost some, and that copy gets a file of its own. An
  empty store is not saved. Nothing in the folder is deleted.
- The invoice pictures go to `صور الفواتير` and those of signed papers to `الورق الموقّع`, each written once. The id at the end of a file's name says
  which it is, so the rest may be renamed. What could not be read or written is left to the
  next save, and does not make the workbook a failed one.
- A restore lists the pages from the workbook, and takes the pictures from the folder when the person
  picks it (`restorePictures.ts`). Each picture is written with its first page, as the rules require.
  An app older than this refuses a backup that lists pages.

A backup is only worth something off the device: where the browser can ask (Chrome on Android and on
the laptop), the person chooses the place first, then the file is built and written there. Closing
the question records nothing. The home screen also warns when posted documents have waited on one
device for a day or more. The workbook import, which happens once, does not start while a balance
differs from the workbook until the person accepts the differences.

The backup workbook has three readable sheets and a `بيانات الاستعادة` sheet holding every
item, entry and draft as JSON (split over rows when long), and the settings: the workbook import
mark and the ledger rows already pasted into Excel. A restore reads only that sheet, keeps each
entry's first posting time in `originalPostedAt`, writes cancels after their targets, and fills in
only the settings the database lacks.

The first row of that sheet says when the file was made and how many documents of each kind it
holds, and every row has a mark made from its text (`backupCheck.ts`). Missing rows and edited ones
are named on the screen, and the rest is restored only once the person accepts that. A document
that cannot be read, or that lost one of its parts, still refuses the whole file. A cancel whose
document is among the lost rows is left out. An older app ignores the counts and the marks; a
file it made cannot tell whether it is whole, and the screen says so. Before the button, the screen
also lists the items, documents, balances and prices that will change (`restoreChanges.ts`), and
the items that differ from the backup, which stay as they are.

## Android app

`android/` builds a small APK that opens the published site full screen in Chrome (a Trusted Web
Activity). It holds no copy of the app: a deploy updates the phone, and a new APK is needed only when
the address (`warehouseHost` in `android/gradle.properties`), the name or the icon changes. Sign-in,
the camera and offline use are Chrome's, so they share its storage. On a phone whose default browser
is another one that can do the same, they are that browser's.

- `public/.well-known/assetlinks.json` ties the site to the APK's signing key. The site must
  be deployed before the app opens anything; a site without this file shows with an address bar. A new key needs a new fingerprint there.
- Build with JDK 17 or newer, the Android SDK (platform 36) and Gradle 8.11 to 8.14:
  `cd android && gradle :app:assembleRelease`. `WAREHOUSE_KEYSTORE` (path) and
  `WAREHOUSE_KEYSTORE_PASSWORD` sign it; without them the file is unsigned. Never commit the key.
- Raise `versionCode` for every APK given out, and sign it with the same key, or phones refuse the
  update.
