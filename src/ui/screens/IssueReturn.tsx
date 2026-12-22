import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../../app/AuthProvider'
import { useData } from '../../data/DataProvider'
import { getDeviceId } from '../../data/deviceId'
import { returnFromBatch } from '../../data/repos/movements'
import type { IssueRow } from '../../domain/entry'
import {
  extraReturns,
  returnableLines,
  returnsOfBatch,
  type ReturnableLine,
} from '../../domain/returns'
import type { Item } from '../../domain/types'
import { Bdi } from '../components/Bdi'
import { BottomSheet } from '../components/BottomSheet'
import { Button } from '../components/Button'
import { ItemName } from '../components/ItemName'
import { QtyStepper } from '../components/QtyStepper'
import styles from './IssueReturn.module.css'

const FAILED = 'المرتجع ما اتسجّلش كله. دوس تاني عشان يكمّل: اللي اتسجّل مش هيتكرر.'

function Name({ code, items }: { readonly code: string; readonly items: readonly Item[] }) {
  const item = items.find((i) => i.code === code)
  return item ? <ItemName item={item} /> : <Bdi>{code}</Bdi>
}

interface FormProps {
  readonly lines: readonly ReturnableLine[]
  readonly items: readonly Item[]
  /** Resolves to why it was refused, or null. */
  readonly onSave: (what: Returning) => Promise<string | null>
}

/** What is being recorded: the lines as they were when it was first pressed. */
interface Returning {
  readonly lines: readonly ReturnableLine[]
  readonly quantities: ReadonlyMap<string, number>
}

/** How many came back of each line; nothing is filled in, so nothing is returned by accident. */
function ReturnForm({ lines: current, items, onSave }: FormProps) {
  // After a save that broke midway, some of it may be recorded: only the very same can go again.
  const [halfway, setHalfway] = useState<Returning | null>(null)
  const lines = halfway?.lines ?? current
  const [quantities, setQuantities] = useState<ReadonlyMap<string, number>>(new Map())
  const [bad, setBad] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const sent = useRef(false)
  const pieces = [...quantities.values()].reduce((n, q) => n + q, 0)
  const over = lines.some((l) => (quantities.get(l.movement.id) ?? 0) > l.left)

  const setValid = (id: string, valid: boolean): void => {
    const next = new Set(bad)
    if (valid) next.delete(id)
    else next.add(id)
    setBad(next)
  }
  const save = (): void => {
    if (sent.current) return
    sent.current = true
    setBusy(true)
    const what = halfway ?? { lines, quantities }
    onSave(what)
      .then(setError)
      .catch(() => {
        setHalfway(what)
        setError(FAILED)
      })
      .finally(() => {
        sent.current = false
        setBusy(false)
      })
  }

  return (
    <div className={styles.form}>
      <ul className={styles.lines} aria-label="اللي رجع">
        {lines.map(({ movement: m, issued, returned, left }) => {
          const qty = quantities.get(m.id) ?? 0
          return (
            <li key={m.id}>
              <span className={styles.text}>
                <b>
                  <Name code={m.itemCode} items={items} />
                </b>
                <small>
                  <Bdi>{m.itemCode}</Bdi> · اتصرف {issued}
                  {returned > 0 ? ` · رجع قبل كده ${returned}` : ''}
                </small>
                {qty > left ? <small className={styles.over}>أقصى حاجة ترجع {left}</small> : null}
              </span>
              {halfway ? (
                <b>{qty}</b>
              ) : left === 0 ? (
                <small>رجع كله</small>
              ) : (
                <QtyStepper
                  value={qty}
                  label={`رجع كام: ${m.itemCode}`}
                  onCommit={(n) => setQuantities((q) => new Map(q).set(m.id, n))}
                  onValidChange={(valid) => setValid(m.id, valid)}
                />
              )}
            </li>
          )
        })}
      </ul>
      {error ? (
        <p className={styles.over} role="alert">
          {error}
        </p>
      ) : null}
      <Button
        variant="primary"
        size="main"
        disabled={busy || pieces === 0 || over || bad.size > 0}
        onClick={save}
      >
        {busy ? 'جاري التسجيل...' : pieces === 0 ? 'سجّل المرتجع' : `سجّل المرتجع (${pieces})`}
      </Button>
    </div>
  )
}

/** On a posted batch: what came back of it, and the button to record more. */
export function IssueReturn({ batch }: { readonly batch: IssueRow }) {
  const { state } = useAuth()
  const { items, movements, outbox } = useData()
  const [open, setOpen] = useState(false)
  const lines = useMemo(() => returnableLines(movements, batch.id), [movements, batch.id])
  const back = useMemo(() => returnsOfBatch(movements, batch.id), [movements, batch.id])
  const extra = useMemo(() => extraReturns(movements, batch.id), [movements, batch.id])
  const cancelled = batch.status === 'cancelled'

  const save = async (what: Returning): Promise<string | null> => {
    if (state.status !== 'signedIn') throw new Error('not signed in')
    const author = { uid: state.user.uid, deviceId: getDeviceId() }
    const result = await returnFromBatch({ batchId: batch.id, ...what, ...author }, outbox)
    if (!result.ok) return result.problems.map((p) => p.message).join(' ')
    setOpen(false)
    return null
  }

  return (
    <div className={styles.box}>
      {back.length > 0 ? (
        <section className={styles.back} aria-label="رجع من الدفعة" data-testid="batch-returns">
          <h2>{cancelled ? 'مرتجع ما اتلغاش مع الدفعة' : 'رجع من الدفعة'}</h2>
          <ul>
            {back.map((m) => (
              <li key={m.id}>
                <span>
                  <Name code={m.itemCode} items={items} />
                </span>
                <b>{m.qty}</b>
              </li>
            ))}
          </ul>
          {cancelled ? (
            <p role="alert">
              المرتجع ده اتسجّل من جهاز تاني وقت الإلغاء، فالرصيد زايد بالعدد ده. سوّيه من كارت
              الصنف.
            </p>
          ) : extra.length > 0 ? (
            <div role="alert">
              <p>
                رجع أكتر من اللي اتصرف، غالبًا اتسجّل من جهازين. الرصيد زايد، سوّيه من كارت الصنف:
              </p>
              <ul>
                {extra.map((e, i) => (
                  <li key={`${e.itemCode}-${i}`}>
                    <Link to={`/items/${e.itemCode}`}>
                      <Name code={e.itemCode} items={items} />
                    </Link>
                    <b>زيادة {e.qty}</b>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      ) : null}
      {cancelled || lines.every((l) => l.left === 0) ? null : (
        <Button onClick={() => setOpen(true)}>رجّع أصناف من الدفعة</Button>
      )}
      <BottomSheet
        open={open}
        title={`مرتجع من دفعة ${batch.number}`}
        onClose={() => setOpen(false)}
      >
        {open ? <ReturnForm lines={lines} items={items} onSave={save} /> : null}
      </BottomSheet>
    </div>
  )
}
