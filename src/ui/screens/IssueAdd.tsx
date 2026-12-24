import { useState, type RefObject } from 'react'
import { itemLabel } from '../../domain/itemLabel'
import type { Item } from '../../domain/types'
import { Scanner } from '../../scan/Scanner'
import type { ScanCode, ScanFeedback, ScanSource } from '../../scan/types'
import { Button } from '../components/Button'
import { ItemPickerSheet } from '../components/ItemPickerSheet'
import { SearchBox } from '../components/SearchBox'
import styles from './IssueAdd.module.css'
import type { IssueRequestFlow } from './useIssueRequest'

export interface IssueAddProps {
  readonly inputRef?: RefObject<HTMLInputElement | null>
  readonly items: readonly Item[]
  readonly flow: IssueRequestFlow
  /** Shown beside each suggestion, so an item that is out is seen before it is picked. */
  readonly balanceOf?: (itemCode: string) => number
  /** Pieces of the item asked for on this batch; 0 when it is not on it. */
  readonly requestedOf: (itemCode: string) => number
  /** In the task bar, which stays in view: only there does the camera open. */
  readonly docked: boolean
  /** The camera. Tests pass a fake. */
  readonly scanSource?: ScanSource
}

const FINISH_TYPING = 'خلّص كتابة الكمية الأول (المس برّه الخانة) وبعدين اقرا الصنف.'

/**
 * Search for an item, or read its barcode with the camera: it goes on the batch at once with one
 * piece, and its card counts the rest.
 */
export function IssueAdd(props: IssueAddProps) {
  const { items, flow, balanceOf, inputRef } = props
  const [camera, setCamera] = useState<'off' | 'on' | 'none'>('off')

  const onCode = (code: ScanCode): ScanFeedback => {
    // The camera still runs behind an open sheet (a substitute, a kit): nothing joins unseen.
    // Not by the focus: a button that goes away inside the sheet drops it.
    if (document.querySelector('[data-state="open"] > [role="dialog"]')) return 'blocked'
    const at = document.activeElement
    // A read now would change the number, or move the list, under the keys.
    const typing = at instanceof HTMLInputElement && at.closest('[data-code]') !== null
    return flow.onScan(code, typing ? FINISH_TYPING : null)
  }

  const last = flow.lastAdded === null ? undefined : items.find((i) => i.code === flow.lastAdded)
  const lastQty = last ? props.requestedOf(last.code) : 0
  return (
    <div className={styles.add}>
      <SearchBox
        clearOnSubmit
        onResolve={flow.onSearch}
        onTextChange={flow.onSearchText}
        suggestFrom={items}
        onPickItem={flow.pick}
        balanceOf={balanceOf}
        inputRef={inputRef}
        action={
          camera === 'none' || !props.docked ? null : (
            <Button onClick={() => setCamera(camera === 'on' ? 'off' : 'on')}>
              {camera === 'on' ? 'اقفل الكاميرا' : 'اقرا بالكاميرا'}
            </Button>
          )
        }
      />
      {camera === 'on' ? (
        <div className={styles.camera} data-camera>
          <Scanner
            fill
            source={props.scanSource}
            onCode={onCode}
            onUnavailable={() => setCamera('none')}
            blockedLabel="لسه ما اتضافش"
          />
        </div>
      ) : null}
      {camera === 'none' ? (
        <p className={styles.note} role="status">
          الكاميرا مش شغالة. دوّر على الصنف بالاسم أو الصفحة.
        </p>
      ) : null}
      {flow.notice ? (
        <p className={styles.notice} role="status" data-testid="notice">
          {flow.notice}
        </p>
      ) : null}
      {camera === 'on' && last && lastQty > 0 ? (
        <p className={styles.last} role="status" data-testid="last-read">
          {itemLabel(last)} · المطلوب <b>{lastQty}</b>
        </p>
      ) : null}
      <ItemPickerSheet
        open={flow.choices !== null}
        title="اختار الصنف"
        note="الرقم ده يطابق أكتر من صنف. اختار الصنف الصح."
        items={items}
        candidates={flow.choices ?? []}
        onPick={(item) => {
          flow.closeChoices()
          flow.pick(item)
        }}
        onClose={flow.closeChoices}
      />
    </div>
  )
}
